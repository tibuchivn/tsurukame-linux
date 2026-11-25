<script lang="ts">
  import { onMount } from 'svelte'

  import {
    api,
    type AnswerResult,
    type LessonDetail,
    type QueueEntry,
  } from './api'

  export let onBack: () => void
  export let onOpenSubject: (subjectId: number) => void

  type Phase = 'list' | 'teach' | 'quiz' | 'done'

  let phase: Phase = 'list'
  let queue: QueueEntry[] = []
  let index = 0
  let detail: LessonDetail | null = null
  let taskType: 'meaning' | 'reading' = 'meaning'
  let answer = ''
  let feedback = ''
  let feedbackKind: 'ok' | 'bad' | ''
  let learned = 0
  let error = ''
  let busy = false
  let batchSize = 5
  let autoplay = false

  onMount(async () => {
    try {
      const settings = await api.settings()
      batchSize = settings.lessonBatchSize
      autoplay = settings.playAudioAutomatically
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
      error = caught instanceof Error ? caught.message : String(caught)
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
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    } finally {
      busy = false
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
        return 'Chính xác'
      case 'imprecise':
        return 'Gần đúng — được tính là đúng, nhưng cố gắng gõ chính xác nhé'
      case 'other_kanji_reading':
        return 'Đó là reading của kanji, không phải của từ này'
      case 'mismatching_okurigana':
        return 'Sai okurigana (phần kana đi kèm)'
      case 'contains_invalid_characters':
        return 'Có ký tự không hợp lệ cho câu trả lời này'
      case 'is_reading_but_want_meaning':
        return 'Bạn đang gõ reading, nhưng câu hỏi cần nghĩa'
      default:
        return 'Chưa đúng'
    }
  }

  function isAccepted(result: AnswerResult): boolean {
    return result.result === 'precise' || result.result === 'imprecise'
  }

  async function submit(): Promise<void> {
    if (detail === null) {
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
      error = caught instanceof Error ? caught.message : String(caught)
    } finally {
      busy = false
    }
  }
</script>

<header>
  <div>
    <h1>Lessons</h1>
    <p class="muted">{learned} đã học · {queue.length} còn lại</p>
  </div>
  <button class="secondary" on:click={onBack}>Về dashboard</button>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if phase === 'list'}
  <section class="card">
    {#if queue.length === 0}
      <p class="muted">Không còn lesson nào.</p>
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
              <span class="muted">{entry.type} · L{entry.level}</span>
            </span>
            <span class="row-actions">
              <button class="secondary" on:click={() => onOpenSubject(entry.subjectId)}>Chi tiết</button>
              <button on:click={() => startLessonAt(position)} disabled={busy}>Học</button>
            </span>
          </li>
        {/each}
      </ol>
    {/if}
  </section>
{/if}

{#if phase === 'teach' && detail}
  <section class="card teach">
    <p class="muted">{detail.type} · Level {detail.level}</p>
    <p class="jp hero">
      {#if detail.type === 'radical' && detail.characterImageUrl}
        <img src={detail.characterImageUrl} alt={detail.meanings[0] ?? ''} />
      {:else}
        {detail.japanese}
      {/if}
    </p>

    <h2>{detail.meanings.join(', ')}</h2>
    {#if detail.primaryReadings.length > 0}
      <p class="jp readings">{detail.primaryReadings.join('、')}</p>
    {/if}
    {#if detail.partsOfSpeech.length > 0}
      <p class="muted">{detail.partsOfSpeech.join(' · ')}</p>
    {/if}

    {#if detail.meaningMnemonic}
      <h3>Ghi nhớ nghĩa</h3>
      <p>{detail.meaningMnemonic}</p>
    {/if}
    {#if detail.readingMnemonic}
      <h3>Ghi nhớ cách đọc</h3>
      <p>{detail.readingMnemonic}</p>
    {/if}

    {#each detail.audioUrls.slice(0, 3) as audioUrl}
      <audio controls src={audioUrl} autoplay={autoplay && audioUrl === detail.audioUrls[0]}></audio>
    {/each}

    <button on:click={beginQuiz}>Bắt đầu kiểm tra</button>
  </section>
{/if}

{#if phase === 'quiz' && detail}
  <section class="card quiz">
    <p class="muted">
      {taskType === 'meaning' ? 'Nghĩa của từ này là gì?' : 'Cách đọc của từ này?'}
    </p>
    <p class="jp hero small">{detail.japanese}</p>

    <form on:submit|preventDefault={submit}>
      <input
        bind:value={answer}
        placeholder={taskType === 'meaning' ? 'gõ nghĩa tiếng Anh' : 'gõ reading (kana)'}
        autocomplete="off"
        autofocus
      />
      {#if feedback}
        <p class={feedbackKind === 'ok' ? 'ok' : 'error'}>{feedback}</p>
      {/if}
      <button type="submit" disabled={busy || answer.trim() === ''}>Trả lời</button>
    </form>
  </section>
{/if}

{#if phase === 'done'}
  <section class="card">
    <h2>Xong lessons</h2>
    <p class="muted">Đã học {learned} mục. Chúng sẽ quay lại ở phần reviews.</p>
    <button on:click={onBack}>Về dashboard</button>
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
