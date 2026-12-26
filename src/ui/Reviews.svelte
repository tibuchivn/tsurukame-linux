<script lang="ts">
  import { onMount, tick } from 'svelte'

  import { errorMessage, api, type AnswerResult, type ReviewState, type ReviewSummary } from './api'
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

  async function start(): Promise<void> {
    busy = true
    error = ''
    try {
      state = await api.reviewStart()
      answer = ''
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
      const response = await api.reviewAnswer(answer)
      feedback = describe(response.result)
      feedbackKind = response.accepted ? 'ok' : 'bad'
      state = response.state
      if (response.sendError) {
        error = tt('reviews.sendError', { error: response.sendError })
      }
      if (response.accepted) {
        answer = ''
        // Wrong answers stay on screen so the user can read the correction.
        feedback = ''
        feedbackKind = ''
      }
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

  async function quit(): Promise<void> {
    try {
      await api.reviewEnd()
    } finally {
      onBack()
    }
  }
</script>

<header>
  <div>
    <h1>{$t('dashboard.queueReviews')}</h1>
    <p class="muted">
      {#if state}
        {$t('reviews.progress', { done: state.completed, total: state.total, left: state.remaining })}
        {#if state.wrappingUp}· {$t('reviews.wrapUp')}{/if}
      {:else}
        {$t('reviews.preparing')}
      {/if}
    </p>
  </div>
  <div class="actions">
    <button class="secondary" on:click={undo} disabled={busy}>Undo</button>
    {#if state?.canOverride}
      <button class="secondary" on:click={overrideAnswer} disabled={busy}>{$t('reviews.wasRight')}</button>
    {/if}
    <button class="secondary" on:click={wrapUp} disabled={busy || state?.wrappingUp}>Wrap up</button>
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
    {#if summary.wrongCounts.length > 0}
      <h3>{$t('reviews.wrongList')}</h3>
      <ul class="wrongs">
        {#each summary.wrongCounts as wrong}
          <li>assignment {wrong.assignmentId} · {wrong.task} · {wrong.count}×</li>
        {/each}
      </ul>
    {/if}
    <button on:click={onBack}>Về dashboard</button>
  </section>
{:else if state?.question}
  <div class="progress">
    <span style="width: {(state.completed / Math.max(1, state.total)) * 100}%"></span>
  </div>

  <section class="card quiz">
    <p class="muted">
      {$t(state.question.taskType === 'meaning' ? 'reviews.question' : 'reviews.questionReading')}
      {#if state.question.wrongSoFar > 0}
        · {$t('reviews.wrongTimes', { count: state.question.wrongSoFar })}
      {/if}
    </p>
    <p class="jp hero">{state.question.japanese}</p>
    <p class="muted">{state.question.type} · L{state.question.level}</p>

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
      {#if feedback}
        <p class={feedbackKind === 'ok' ? 'ok' : 'error'}>{feedback}</p>
      {/if}
      <button type="submit" disabled={busy || answer.trim() === ''}>{$t('reviews.answer')}</button>
    </form>
  </section>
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

  .wrongs {
    margin: 0;
    padding-left: 1.1rem;
    color: var(--muted);
  }
</style>
