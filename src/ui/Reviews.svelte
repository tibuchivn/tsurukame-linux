<script lang="ts">
  import { onMount, tick } from 'svelte'

  import {
    errorMessage,
    api,
    type AnswerResult,
    type FormattedSegment,
    type ReviewState,
    type ReviewSummary,
  } from './api'
  import { t, tt } from './i18n'
  import { applyKanaKeystroke } from './kanaTyping'

  export let onBack: () => void

  let state: ReviewState | null = null
  let summary: ReviewSummary | null = null
  let answer = ''
  let feedback = ''
  let feedbackKind: 'ok' | 'bad' | '' = ''
  let error = ''
  let busy = false
  let showAccuracy = true
  let answerEl: HTMLInputElement | null = null

  /** Theory card shown after a wrong answer: the right value + the mnemonic for it. */
  interface Reveal {
    subjectId: number
    taskType: 'meaning' | 'reading'
    correct: string
    mnemonic: FormattedSegment[]
    hint?: string
    /** Hán Việt, only once the reading for this word has been answered (never for a meaning). */
    han: string | null
  }
  let reveal: Reveal | null = null

  /**
   * After a wrong answer the next question waits behind the "Next" button: the user
   * reads the theory card first. `pending` is the state we switch to on that click.
   */
  let pending: ReviewState | null = null
  let paused = false

  /** subjectId -> Hán Việt from the bundled dictionary (local lookup, no network). */
  let hanviet: Record<number, { han: string | null; reading: string | null }> = {}

  /** The word that was just answered correctly, shown under the next question. */
  let lastWord: { japanese: string; reading: string | null; han: string | null } | null = null

  async function preloadHan(subjectId: number, japanese: string): Promise<void> {
    if (hanviet[subjectId] !== undefined) {
      return
    }
    try {
      const entry = await api.hanViet(japanese)
      hanviet = { ...hanviet, [subjectId]: { han: entry.han, reading: entry.reading } }
    } catch {
      // No Hán Việt line is fine; the review itself must not care.
    }
  }

  function preloadQuestion(next: ReviewState | null): void {
    if (next?.question) {
      void preloadHan(next.question.subjectId, next.question.japanese)
    }
  }

  /**
   * Live romaji → kana, the way the iOS app behaves: only reading questions convert,
   * the caret stays where the kana ends, and paste/IME input is left to the browser.
   */
  function onBeforeInput(event: InputEvent): void {
    if (state?.question?.taskType !== 'reading') {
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
      showAccuracy = settings.showReviewAccuracy
      document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
    } catch {
      // Settings are optional here.
    }
    await start()
  })

  /** After a wrong answer, fetch the subject so the theory can be shown. */
  async function buildReveal(subjectId: number, taskType: 'meaning' | 'reading'): Promise<Reveal | null> {
    try {
      const detail = await api.subject(subjectId)
      if (taskType === 'meaning') {
        return {
          subjectId,
          taskType,
          correct: detail.meanings.join(', '),
          mnemonic: detail.meaningMnemonic,
          hint: detail.meaningHint,
          han: null,
        }
      }
      return {
        subjectId,
        taskType,
        correct: [...detail.primaryReadings, ...detail.alternateReadings].join(', '),
        mnemonic: detail.readingMnemonic,
        hint: detail.readingHint,
        han: null,
      }
    } catch {
      return null
    }
  }

  async function start(): Promise<void> {
    busy = true
    error = ''
    try {
      state = await api.reviewStart()
      answer = ''
      reveal = null
      pending = null
      paused = false
      lastWord = null
      preloadQuestion(state)
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  function describe(result: AnswerResult): string {
    switch (result.result) {
      case 'precise':
        return tt('feedback.precise')
      case 'imprecise':
        return tt('feedback.impreciseShort')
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

  /** "I was right": regrade the previous wrong answer as correct (iOS override). */
  async function overrideAnswer(): Promise<void> {
    busy = true
    error = ''
    try {
      const response = await api.reviewOverride()
      state = response.state
      feedback = ''
      feedbackKind = ''
      answer = ''
      reveal = null
      pending = null
      paused = false
      lastWord = null
      preloadQuestion(state)
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  async function submit(): Promise<void> {
    if (answer.trim() === '') {
      return
    }
    busy = true
    error = ''
    try {
      const asked = state?.question ?? null
      const response = await api.reviewAnswer(answer)
      lastWord = null
      feedback = describe(response.result)
      feedbackKind = response.accepted ? 'ok' : 'bad'
      // The box must be empty for the next question, right or wrong: a leftover answer
      // looks like the app already filled it in.
      answer = ''
      if (response.sendError) {
        error = tt('reviews.sendError', { error: response.sendError })
      }
      if (response.accepted) {
        // Correct answers go straight on; no theory card needed.
        state = response.state
        feedback = ''
        feedbackKind = ''
        reveal = null
        pending = null
        paused = false
        if (asked !== null) {
          await preloadHan(asked.subjectId, asked.japanese)
          const entry = hanviet[asked.subjectId]
          // A right meaning is not the end of the word: its reading question comes next and
          // showing '日 · にち · NHẬT' here would hand over the answer. Only the last task of
          // the word (its reading, or the sole meaning of a radical) earns the Hán Việt line.
          const wordDone = asked.taskType === 'reading' || asked.type === 'radical'
          lastWord = wordDone
            ? {
                japanese: asked.japanese,
                reading: asked.reading ?? entry?.reading ?? null,
                han: entry?.han ?? null,
              }
            : null
        }
        preloadQuestion(state)
      } else {
        // Hold the next question back until the user has read the card and pressed Next.
        pending = response.state
        paused = true
        state = asked === null ? response.state : { ...response.state, question: asked }
        if (asked !== null) {
          await preloadHan(asked.subjectId, asked.japanese)
          const built = await buildReveal(asked.subjectId, asked.taskType)
          const wordDone = asked.taskType === 'reading' || asked.type === 'radical'
          reveal =
            built === null
              ? null
              : { ...built, han: wordDone ? (hanviet[asked.subjectId]?.han ?? null) : null }
        }
      }
      if (paused === false && state.finished) {
        summary = await api.reviewSummary()
      }
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  /** Leaves the theory card and shows the question the engine is already on. */
  async function next(): Promise<void> {
    if (pending === null) {
      return
    }
    busy = true
    try {
      state = pending
      pending = null
      paused = false
      reveal = null
      feedback = ''
      feedbackKind = ''
      preloadQuestion(state)
      if (state.finished) {
        summary = await api.reviewSummary()
      }
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  async function undo(): Promise<void> {
    busy = true
    try {
      state = await api.reviewUndo()
      summary = null
      feedback = ''
      feedbackKind = ''
      answer = ''
      reveal = null
      pending = null
      paused = false
      lastWord = null
      preloadQuestion(state)
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  async function wrapUp(): Promise<void> {
    busy = true
    try {
      state = await api.reviewWrapUp()
      if (state.finished) {
        summary = await api.reviewSummary()
      }
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  /** Enter is the same as pressing Next while the theory card is up. */
  function onKeydown(event: KeyboardEvent): void {
    if (!paused || busy || event.repeat || event.key !== 'Enter') {
      return
    }
    event.preventDefault()
    void next()
  }

  async function quit(): Promise<void> {
    try {
      await api.reviewEnd()
    } finally {
      onBack()
    }
  }
</script>

<svelte:window on:keydown={onKeydown} />

<header>
  <div>
    <h1>{$t('dashboard.queueReviews')}</h1>
    <p class="muted">
      {#if state}
        {$t('reviews.progress', { done: state.completed, total: state.total, left: state.remaining })}
        {#if state.answered !== undefined && state.answered > 0}
          · {$t('reviews.liveAccuracy', {
            correct: state.correct ?? 0,
            answered: state.answered,
            accuracy: state.accuracy ?? 100,
          })}
        {/if}
        {#if state.wrappingUp}· {$t('reviews.wrapUp')}{/if}
      {:else}
        {$t('reviews.preparing')}
      {/if}
    </p>
  </div>
  <div class="actions">
    <button class="secondary" on:click={undo} disabled={busy}>{$t('reviews.undo')}</button>
    {#if state?.canOverride}
      <button class="secondary" on:click={overrideAnswer} disabled={busy}>{$t('reviews.wasRight')}</button>
    {/if}
    {#if paused}
      <button class="primary next" on:click={next} disabled={busy}>{$t('reviews.next')} →</button>
    {/if}
    <button class="secondary" on:click={wrapUp} disabled={busy || state?.wrappingUp}>
      {$t('reviews.wrapUpNow')}
    </button>
    <button class="secondary" on:click={quit}>{$t('reviews.quit')}</button>
  </div>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if state?.total === 0}
  <section class="card">
    <p class="muted">{$t('reviews.none')}</p>
    <button on:click={onBack}>{$t('common.back')}</button>
  </section>
{:else if summary}
  <section class="card">
    <h2>{$t('reviews.summaryTitle')}</h2>
    <p>
      {$t('reviews.summaryBody', { reviewed: summary.reviewed, total: summary.total })}
      {#if showAccuracy}
        · {$t('reviews.accuracy', {
          accuracy: summary.accuracy,
          correct: summary.tasksCorrect,
          answered: summary.tasksAnswered,
        })}
      {/if}
    </p>
    {#if summary.missed && summary.missed.length > 0}
      <h3>{$t('reviews.wrongList')}</h3>
      <ul class="wrongs rich">
        {#each summary.missed as wrong}
          <li>
            <span class="jp glyph">{wrong.japanese}</span>
            <span>
              <strong>{wrong.primaryMeaning}</strong>
              {#if wrong.primaryReading}
                <span class="muted jp"> · {wrong.primaryReading}</span>
              {/if}
              <br />
              <span class="muted">
                <span class="missed">
                  {$t(wrong.task === 'meaning' ? 'dashboard.missedMeaning' : 'dashboard.missedReading')}
                </span>
                · {wrong.count}× · {wrong.stageName} · {wrong.type}
              </span>
            </span>
          </li>
        {/each}
      </ul>
    {:else if summary.wrongCounts.length > 0}
      <h3>{$t('reviews.wrongList')}</h3>
      <ul class="wrongs">
        {#each summary.wrongCounts as wrong}
          <li>{$t('reviews.wrongItem', { id: wrong.assignmentId, task: wrong.task, count: wrong.count })}</li>
        {/each}
      </ul>
    {/if}
    <button on:click={onBack}>{$t('reviews.backToDashboard')}</button>
  </section>
{:else if state?.question}
  <div class="progress">
    <span style="width: {(state.completed / Math.max(1, state.total)) * 100}%"></span>
  </div>

  <section class="card quiz {state.question.type}">
    <p class="muted">
      {$t(state.question.taskType === 'meaning' ? 'reviews.question' : 'reviews.questionReading')}
      {#if state.question.wrongSoFar > 0}
        · {$t('reviews.wrongTimes', { count: state.question.wrongSoFar })}
      {/if}
    </p>
    <p class="jp hero">{state.question.japanese}</p>
    <p class="muted meta">
      {state.question.type} · {$t('common.level')} {state.question.level} · {state.question.stageName}
    </p>

    {#if paused}
      <p class="muted">{feedback || $t('reviews.nextHint')} · {$t('reviews.nextEnter')}</p>
    {:else}
      <form on:submit|preventDefault={submit}>
        <input
          bind:this={answerEl}
          bind:value={answer}
          on:beforeinput={onBeforeInput}
          placeholder={$t(
            state.question.taskType === 'meaning'
              ? 'lessons.meaningPlaceholder'
              : 'reviews.readingPlaceholder',
          )}
          autocomplete="off"
          autofocus
        />
        <button type="submit" disabled={busy || answer.trim() === ''}>{$t('reviews.answer')}</button>
      </form>
    {/if}
  </section>

  {#if lastWord && !paused}
    <p class="muted last-word">
      <span class="jp">{lastWord.japanese}</span>
      {#if lastWord.reading} · <span class="jp">{lastWord.reading}</span>{/if}
      {#if lastWord.han} · <span class="han">{lastWord.han}</span>{/if}
    </p>
  {/if}

  {#if reveal}
    <section class="card reveal">
      {#if reveal.han}
        <p class="han-big">{reveal.han}</p>
      {/if}
      <h3>{$t('reviews.correctAnswer')}</h3>
      <p class="jp correct-answer">{reveal.correct}</p>
      {#if reveal.mnemonic.length > 0}
        <h3>{$t(reveal.taskType === 'meaning' ? 'detail.meaningMnemonic' : 'detail.readingMnemonic')}</h3>
        <p class="mnemonic">
          {#each reveal.mnemonic as segment}
            <span class={segment.formats.join(' ')}>{segment.text}</span>
          {/each}
        </p>
      {/if}
      {#if reveal.hint}
        <p class="muted">{reveal.hint}</p>
      {/if}
    </section>
  {/if}
{:else if state?.finished}
  <section class="card">
    <p class="muted">{$t('reviews.end')}</p>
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

  h3 {
    margin: 1rem 0 0.35rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  .actions {
    display: flex;
    gap: 0.5rem;
  }

  .progress {
    height: 6px;
    border-radius: 999px;
    background: var(--panel-2);
    overflow: hidden;
    margin-bottom: 0.85rem;
  }

  .progress span {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.2s ease;
  }

  .quiz {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    border-left: 6px solid var(--type-color, var(--panel-2));
    background: color-mix(in srgb, var(--type-color, var(--panel)) 13%, var(--panel));
  }

  .quiz.radical {
    --type-color: var(--type-radical);
  }

  .quiz.kanji {
    --type-color: var(--type-kanji);
  }

  .quiz.vocabulary {
    --type-color: var(--type-vocabulary);
  }

  .meta {
    color: var(--type-color, var(--muted));
    margin: 0.15rem 0 0;
  }

  .hero {
    font-size: calc(4rem * var(--jp-scale, 1));
    margin: 0.25rem 0;
    line-height: 1.1;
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

  .next {
    font-weight: 600;
  }

  .reveal {
    margin-top: 0.85rem;
  }

  .han-big {
    margin: 0 0 0.35rem;
    font-size: 1.6rem;
    letter-spacing: 0.08em;
    color: var(--text);
    font-weight: 600;
  }

  .han {
    letter-spacing: 0.06em;
    color: var(--text);
  }

  .last-word {
    margin: 0.6rem 0 0;
  }

  .correct-answer {
    font-size: 1.4rem;
    margin: 0 0 0.25rem;
  }

  .mnemonic {
    margin: 0 0 0.25rem;
  }

  .wrongs {
    margin: 0;
    padding-left: 1.1rem;
    color: var(--muted);
  }

  .wrongs.rich {
    list-style: none;
    padding-left: 0;
  }

  .wrongs.rich li {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.4rem 0;
    border-top: 1px solid var(--panel-2);
  }

  .glyph {
    font-size: 1.6rem;
    line-height: 1;
  }

  .missed {
    color: var(--accent);
  }
</style>
