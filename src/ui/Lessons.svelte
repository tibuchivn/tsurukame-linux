<script lang="ts">
  import { onMount, tick } from 'svelte'

  import { errorMessage, api,
    type AnswerResult,
    type LessonDetail,
    type QueueEntry, } from './api'
  import { t, tt } from './i18n'
  import { applyKanaKeystroke, hasUnconvertedLatin } from './kanaTyping'

  export let onBack: () => void
  export let onOpenSubject: (subjectId: number) => void

  type Phase = 'list' | 'teach' | 'quiz' | 'done'

  let phase: Phase = 'list'
  let queue: QueueEntry[] = []
  let index = 0
  let detail: LessonDetail | null = null
  /** Hán Việt of the word being taught, from the bundled dictionary (null when unknown). */
  let hanViet: string | null = null
  /** Vietnamese senses of the word (Mazii integration only). */
  let viMeaning: string | null = null
  let maziiOn = false
  let taskType: 'meaning' | 'reading' = 'meaning'
  let answer = ''
  let feedback = ''
  let feedbackKind: 'ok' | 'bad' | ''
  let learned = 0
  let error = ''
  let busy = false
  let batchSize = 5
  let autoplay = false
  let answerEl: HTMLInputElement | null = null

  /** Same live conversion as the review screen (reading quiz only). */
  function onBeforeInput(event: InputEvent): void {
    if (taskType !== 'reading') {
      return
    }
    if (event.inputType !== 'insertText' || event.data === null || event.data.length !== 1) {
      return
    }
    const element = answerEl
    if (element === null) {
      return
    }
    const caret = element.selectionStart ?? element.value.length
    const selectionEnd = element.selectionEnd ?? caret
    const result = applyKanaKeystroke({ text: element.value, caret, selectionEnd }, event.data)
    if (!result.handled) {
      return
    }
    event.preventDefault()
    answer = result.text
    void tick().then(() => {
      answerEl?.setSelectionRange(result.caret, result.caret)
    })
  }

  onMount(async () => {
    try {
      const settings = await api.settings()
      batchSize = settings.lessonBatchSize
      autoplay = settings.playAudioAutomatically
      maziiOn = settings.maziiIntegration
      document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
    } catch {
      // Settings are optional here.
    }
    await loadQueue()
  })

  async function loadQueue(): Promise<void> {
    try {
      const result = await api.queue('lessons')
      // iOS `lessonBatchSize`: one session teaches at most this many subjects.
      queue = result.items.slice(0, batchSize)
      if (queue.length === 0) {
        phase = 'done'
      }
    } catch (caught) {
      error = errorMessage(caught)
    }
  }

  function needsReading(current: LessonDetail): boolean {
    return current.primaryReadings.length > 0
  }

  async function startLessonAt(position: number): Promise<void> {
    busy = true
    error = ''
    feedback = ''
    answer = ''
    try {
      const entry = queue[position]
      if (entry === undefined) {
        phase = 'done'
        return
      }
      detail = await api.lesson(entry.subjectId)
      index = position
      taskType = 'meaning'
      phase = 'teach'
      hanViet = null
      viMeaning = null
      void loadHanViet(detail.japanese)
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  async function loadHanViet(word: string): Promise<void> {
    if (!maziiOn) {
      hanViet = null
      viMeaning = null
      return
    }
    try {
      const entry = await api.hanViet(word, true)
      hanViet = entry.han
      viMeaning = entry.mean
    } catch {
      hanViet = null
      viMeaning = null
    }
  }

  function beginQuiz(): void {
    taskType = 'meaning'
    answer = ''
    feedback = ''
    phase = 'quiz'
  }

  function describe(result: AnswerResult): string {
    switch (result.result) {
      case 'precise':
        return tt('feedback.precise')
      case 'imprecise':
        return tt('feedback.imprecise')
      case 'other_kanji_reading':
        return tt('feedback.kanjiReading')
      case 'mismatching_okurigana':
        return tt('feedback.okurigana')
      case 'contains_invalid_characters':
        return tt('feedback.invalidChars')
      case 'is_reading_but_want_meaning':
        return tt('feedback.meaningExpected')
      default:
        return tt('feedback.incorrect')
    }
  }

  function isAccepted(result: AnswerResult): boolean {
    return result.result === 'precise' || result.result === 'imprecise'
  }

  async function submit(): Promise<void> {
    if (detail === null) {
      return
    }
    // Reading answers must be kana: Latin letters mean the romaji was never converted
    // (pasted, or a half-typed syllable) — don't send that to the grader.
    if (taskType === 'reading' && hasUnconvertedLatin(answer)) {
      feedbackKind = 'bad'
      feedback = tt('feedback.latinReading')
      answerEl?.focus()
      return
    }
    busy = true
    error = ''
    try {
      const result = await api.answer(detail.subjectId, taskType, answer)
      const accepted = isAccepted(result)
      feedbackKind = accepted ? 'ok' : 'bad'
      feedback = describe(result)

      if (!accepted) {
        return
      }

      if (taskType === 'meaning' && needsReading(detail)) {
        taskType = 'reading'
        answer = ''
        feedback = ''
        feedbackKind = ''
        return
      }

      // Both answers accepted: mark the lesson started and move on.
      const entry = queue[index]
      if (entry !== undefined) {
        await api.startLesson(entry.assignmentId)
      }
      learned += 1
      await loadQueue()
      if (index + 1 < queue.length) {
        await startLessonAt(index + 1)
      } else {
        phase = 'done'
      }
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }
</script>

<header>
  <div>
    <h1>Lessons</h1>
    <p class="muted">{$t('lessons.remaining', { learned, count: queue.length })}</p>
  </div>
  <button class="secondary" on:click={onBack}>{$t('common.back')}</button>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if phase === 'list'}
  <section class="card">
    {#if queue.length === 0}
      <p class="muted">{$t('lessons.none')}</p>
    {:else}
      <ol class="lessons">
        {#each queue as entry, position}
          <li>
            <span class="jp glyph">{entry.japanese}</span>
            <span>
              <strong>{entry.primaryMeaning}</strong>
              {#if entry.primaryReading}
                <span class="muted jp"> · {entry.primaryReading}</span>
              {/if}
              <br />
              <span class="muted">{entry.type} · {$t('common.level')} {entry.level}</span>
            </span>
            <span class="row-actions">
              <button class="secondary" on:click={() => onOpenSubject(entry.subjectId)}>
                {$t('lessons.openDetail')}
              </button>
              <button on:click={() => startLessonAt(position)} disabled={busy}>
                {$t('lessons.start')}
              </button>
            </span>
          </li>
        {/each}
      </ol>
    {/if}
  </section>
{/if}

{#if phase === 'teach' && detail}
  <section class="card teach {detail.type}">
    <p class="muted meta">
      {detail.type} · {$t('common.level')} {detail.level}{#if detail.assignment?.stageName}
        · {detail.assignment.stageName}{/if}
    </p>
    <p class="jp hero">
      {#if detail.type === 'radical' && detail.characterImageUrl}
        <img src={detail.characterImageUrl} alt={detail.meanings[0] ?? ''} />
      {:else}
        {detail.japanese}
      {/if}
    </p>

    <h2>{detail.meanings.join(', ')}</h2>
    {#if viMeaning}
      <p class="vi-meaning">{viMeaning}</p>
    {/if}
    {#if detail.primaryReadings.length > 0}
      <p class="jp readings">{detail.primaryReadings.join('、')}</p>
    {/if}
    {#if hanViet}
      <p class="hanviet">{hanViet}</p>
    {/if}
    {#if detail.partsOfSpeech.length > 0}
      <p class="muted">{detail.partsOfSpeech.join(' · ')}</p>
    {/if}

    {#if detail.meaningMnemonic}
      <h3>{$t('lessons.meaningMnemonic')}</h3>
      <p>{detail.meaningMnemonic}</p>
    {/if}
    {#if detail.readingMnemonic}
      <h3>{$t('lessons.readingMnemonic')}</h3>
      <p>{detail.readingMnemonic}</p>
    {/if}

    {#each detail.audioUrls.slice(0, 3) as audioUrl}
      <audio controls src={audioUrl} autoplay={autoplay && audioUrl === detail.audioUrls[0]}></audio>
    {/each}

    <button on:click={beginQuiz}>{$t('lessons.startQuiz')}</button>
  </section>
{/if}

{#if phase === 'quiz' && detail}
  <section class="card quiz {detail.type}">
    <p class="muted">
      {$t(taskType === 'meaning' ? 'reviews.question' : 'reviews.questionReading')}
    </p>
    <p class="jp hero small">{detail.japanese}</p>
    <p class="muted meta">
      {detail.type} · {$t('common.level')} {detail.level}{#if detail.assignment?.stageName}
        · {detail.assignment.stageName}{/if}
    </p>

    <form on:submit|preventDefault={submit}>
      <input
        bind:this={answerEl}
        bind:value={answer}
        on:beforeinput={onBeforeInput}
        placeholder={$t(taskType === 'meaning' ? 'lessons.meaningPlaceholder' : 'lessons.readingPlaceholder')}
        autocomplete="off"
        autofocus
      />
      {#if feedback}
        <p class={feedbackKind === 'ok' ? 'ok' : 'error'}>{feedback}</p>
      {/if}
      <button type="submit" disabled={busy || answer.trim() === ''}>{$t('lessons.answer')}</button>
    </form>
  </section>
{/if}

{#if phase === 'done'}
  <section class="card">
    <h2>{$t('lessons.finished')}</h2>
    <p class="muted">{$t('lessons.done', { count: learned })}</p>
    <button on:click={onBack}>{$t('common.back')}</button>
  </section>
{/if}

<style>
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    margin-bottom: 1.25rem;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  h2 {
    margin: 0.25rem 0 0.5rem;
  }

  h3 {
    margin: 1rem 0 0.25rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  .lessons {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }

  .lessons li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0.9rem;
    background: var(--panel-2);
    border-radius: 10px;
    padding: 0.6rem 0.8rem;
  }

  .row-actions {
    display: flex;
    gap: 0.4rem;
  }

  .glyph {
    font-size: 1.7rem;
    min-width: 2.4rem;
    text-align: center;
  }

  .teach,
  .quiz {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.4rem;
    border-left: 6px solid var(--type-color, var(--panel-2));
    background: color-mix(in srgb, var(--type-color, var(--panel)) 13%, var(--panel));
  }

  .teach.radical,
  .quiz.radical {
    --type-color: var(--type-radical);
  }

  .teach.kanji,
  .quiz.kanji {
    --type-color: var(--type-kanji);
  }

  .teach.vocabulary,
  .quiz.vocabulary {
    --type-color: var(--type-vocabulary);
  }

  .meta {
    color: var(--type-color, var(--muted));
    margin: 0;
  }

  .hanviet {
    margin: 0;
    font-size: 1.1rem;
    letter-spacing: 0.08em;
    color: var(--muted);
  }

  .hero {
    font-size: calc(4rem * var(--jp-scale, 1));
    margin: 0.25rem 0;
    line-height: 1.1;
  }

  .hero.small {
    font-size: 2.6rem;
  }

  .hero img {
    width: 96px;
    height: 96px;
  }

  .readings {
    font-size: 1.2rem;
    margin: 0;
  }

  .ok {
    color: var(--ok);
  }

  form {
    width: 100%;
    margin-top: 0.75rem;
  }

  form button {
    margin-top: 0.75rem;
  }

  audio {
    width: 100%;
    max-width: 320px;
    margin-top: 0.5rem;
  }
</style>
