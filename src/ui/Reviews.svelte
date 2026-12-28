<script lang="ts">
  import { onMount, tick } from 'svelte'

  import {
    errorMessage,
    api,
    type AnswerResult,
    type FormattedSegment,
    type ReviewQuestion,
    type ReviewState,
    type ReviewSummary,
  } from './api'
  import { t, tt } from './i18n'
  import { applyKanaKeystroke, hasUnconvertedLatin } from './kanaTyping'

  export let onBack: () => void

  let state: ReviewState | null = null
  let summary: ReviewSummary | null = null
  let answer = ''
  let feedback = ''
  let feedbackKind: 'ok' | 'bad' | '' = ''
  /**
   * The verdict banner: a big green "✓ Correct" that stays for a moment before the next
   * question replaces it, or a red "✕ Incorrect" that stays next to the answer card.
   */
  let verdict: { kind: 'ok' | 'bad'; detail: string } | null = null
  /** How long the green banner is shown before moving on to the next question. */
  const CORRECT_PAUSE_MS = 550
  let error = ''
  /** Shown under the answer box when a reading answer still contains Latin letters. */
  let inputError = ''
  let busy = false
  let showAccuracy = true
  /** Mazii integration (Hán Việt, kanji breakdown, Vietnamese senses) — off hides all of it. */
  let maziiOn = false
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
    /** Vietnamese senses of the word (Mazii), shown under the answer. */
    vi: string | null
  }
  let reveal: Reveal | null = null

  /**
   * After a wrong answer the next question waits behind the "Next" button: the user
   * reads the theory card first. `pending` is the state we switch to on that click.
   */
  let pending: ReviewState | null = null
  let paused = false

  /** subjectId -> Hán Việt / Vietnamese senses from the bundled dictionary (no network). */
  let hanviet: Record<
    number,
    { han: string | null; reading: string | null; mean: string | null }
  > = {}

  /** One kanji of the answered word, with its Hán Việt (local dictionary). */
  type KanjiHint = { char: string; han: string | null }

  /** The word that was just answered correctly, shown under the next question. */
  let lastWord: {
    japanese: string
    reading: string | null
    han: string | null
    meaning: string | null
    /** Vietnamese senses (Mazii integration only). */
    vi: string | null
    kanji: KanjiHint[]
  } | null = null

  /** char -> Hán Việt, so a kanji is looked up once per session. */
  let kanjiHan: Record<string, string | null> = {}

  const KANJI = /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]$/

  async function hanOfChar(char: string): Promise<string | null> {
    if (!maziiOn) {
      return null
    }
    if (char in kanjiHan) {
      return kanjiHan[char]
    }
    let han: string | null = null
    try {
      han = (await api.hanViet(char, true)).han
    } catch {
      // Missing dictionary entry: the line simply omits the Hán Việt.
    }
    kanjiHan = { ...kanjiHan, [char]: han }
    return han
  }

  /**
   * Builds the strip shown under the next question. For a vocabulary that ends its tasks it
   * also collects the word's primary meaning and each kanji with its Hán Việt, so the strip
   * reads:   word · reading · Meaning / Kanji / 関 - QUAN / 心 - TÂM
   */
  async function buildLastWord(asked: ReviewQuestion): Promise<void> {
    const entry = maziiOn
      ? await ensureHan(asked.subjectId, asked.japanese)
      : { han: null, reading: null, mean: null }
    let meaning: string | null = null
    const kanji: KanjiHint[] = []
    if (asked.type === 'vocabulary') {
      try {
        const detail = await api.subject(asked.subjectId)
        meaning = detail.meanings[0] ?? null
        if (maziiOn) {
          const chars = [
            ...new Set(
              detail.components
                .map((component) => component.japanese)
                .filter((char) => KANJI.test(char)),
            ),
          ]
          const hans = await Promise.all(chars.map((char) => hanOfChar(char)))
          chars.forEach((char, index) => kanji.push({ char, han: hans[index] ?? null }))
        }
      } catch {
        // No breakdown is fine; fall back to the plain line.
      }
    }
    lastWord = {
      japanese: asked.japanese,
      reading: asked.reading ?? entry.reading ?? null,
      han: entry.han,
      meaning,
      vi: entry.mean,
      kanji,
    }
  }

  async function preloadHan(subjectId: number, japanese: string): Promise<void> {
    if (!maziiOn || hanviet[subjectId] !== undefined) {
      return
    }
    try {
      const entry = await api.hanViet(japanese)
      hanviet = {
        ...hanviet,
        [subjectId]: { han: entry.han, reading: entry.reading, mean: entry.mean },
      }
    } catch {
      // No Hán Việt line is fine; the review itself must not care.
    }
  }

  /**
   * Hán Việt to show on screen: the preloaded local value when it has one, otherwise one
   * call that lets the server ask Mazii (result is cached in cache.db either way).
   */
  async function ensureHan(
    subjectId: number,
    japanese: string,
  ): Promise<{ han: string | null; reading: string | null; mean: string | null }> {
    if (!maziiOn) {
      return { han: null, reading: null, mean: null }
    }
    const known = hanviet[subjectId]
    if (known !== undefined && known.han !== null) {
      return known
    }
    try {
      const entry = await api.hanViet(japanese, true)
      const value = { han: entry.han, reading: entry.reading, mean: entry.mean }
      hanviet = { ...hanviet, [subjectId]: value }
      return value
    } catch {
      return known ?? { han: null, reading: null, mean: null }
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
      maziiOn = settings.maziiIntegration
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
      verdict = null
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
      // The "I was right" override replaces the wrong verdict with the next question: clear
      // the red banner too, or the form stays hidden behind it and nothing can be answered.
      verdict = null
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

  // The message goes away as soon as the text is fixed (all kana, or just a trailing n).
  $: if (
    inputError !== '' &&
    !(state?.question?.taskType === 'reading' && hasUnconvertedLatin(answer))
  ) {
    inputError = ''
  }

  async function submit(): Promise<void> {
    if (answer.trim() === '') {
      return
    }
    // A reading answer with Latin letters never got converted to kana (pasted text, IME
    // mix-up, half-typed romaji): submitting it would just burn the review as wrong.
    if (state?.question?.taskType === 'reading' && hasUnconvertedLatin(answer)) {
      inputError = tt('feedback.latinReading')
      answerEl?.focus()
      return
    }
    inputError = ''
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
        // Correct answers go straight on after a short, clearly visible confirmation; no
        // theory card needed.
        const nextState = response.state
        const precise = response.result.result === 'precise'
        verdict = { kind: 'ok', detail: precise ? '' : describe(response.result) }
        feedback = ''
        feedbackKind = ''
        reveal = null
        pending = null
        paused = false
        await new Promise((resolve) => setTimeout(resolve, CORRECT_PAUSE_MS))
        verdict = null
        state = nextState
        if (asked !== null) {
          // A right meaning is not the end of the word: its reading question comes next and
          // showing '日 · にち · NHẬT' here would hand over the answer. Only the last task of
          // the word (its reading, or the sole meaning of a radical) earns the strip.
          const wordDone = asked.taskType === 'reading' || asked.type === 'radical'
          if (wordDone) {
            await buildLastWord(asked)
          } else {
            await preloadHan(asked.subjectId, asked.japanese)
            lastWord = null
          }
        }
        preloadQuestion(state)
      } else {
        // Hold the next question back until the user has read the card and pressed Next.
        verdict = { kind: 'bad', detail: describe(response.result) }
        pending = response.state
        paused = true
        state = asked === null ? response.state : { ...response.state, question: asked }
        if (asked !== null) {
          const built = await buildReveal(asked.subjectId, asked.taskType)
          const wordDone = asked.taskType === 'reading' || asked.type === 'radical'
          const entry = maziiOn
            ? await ensureHan(asked.subjectId, asked.japanese)
            : { han: null, reading: null, mean: null }
          const hin = wordDone ? entry.han : null
          reveal = built === null ? null : { ...built, han: hin, vi: entry.mean }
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
      verdict = null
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
      verdict = null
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
        {#if state.wrappingUp}
          {$t('reviews.wrapUpLeft', { left: state.wrapUpLeft ?? 0 })}
        {:else}
          {$t('reviews.progress', { done: state.completed, total: state.total, left: state.remaining })}
        {/if}
        {#if state.answered !== undefined && state.answered > 0}
          · {$t('reviews.liveAccuracy', {
            correct: state.correct ?? 0,
            answered: state.answered,
            accuracy: state.accuracy ?? 100,
          })}
        {/if}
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

    {#if verdict}
      <p class="verdict {verdict.kind}">
        <span class="verdict-mark">{verdict.kind === 'ok' ? '✓' : '✕'}</span>
        {$t(verdict.kind === 'ok' ? 'reviews.correct' : 'reviews.incorrect')}
      </p>
      {#if verdict.detail}
        <p class="verdict-detail">{verdict.detail}</p>
      {/if}
      {#if paused}
        <p class="muted">{$t('reviews.nextHint')} · {$t('reviews.nextEnter')}</p>
      {/if}
    {:else if paused}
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
        {#if inputError}
          <p class="error field-error" role="alert">{inputError}</p>
        {/if}
        <button type="submit" disabled={busy || answer.trim() === ''}>{$t('reviews.answer')}</button>
      </form>
    {/if}
  </section>

  {#if lastWord && !paused}
    <div class="muted last-word">
      <p class="last-word-main">
        <span class="jp">{lastWord.japanese}</span>
        {#if lastWord.reading} · <span class="jp">{lastWord.reading}</span>{/if}
        {#if lastWord.meaning} · <span class="meaning">{lastWord.meaning}</span>{/if}
        {#if lastWord.vi} · <span class="vi-meaning">{lastWord.vi}</span>{/if}
        {#if lastWord.kanji.length === 0 && lastWord.han}
          · <span class="han">{lastWord.han}</span>
        {/if}
      </p>
      {#if lastWord.kanji.length > 0}
        <p class="last-word-label">{$t('reviews.kanji')}</p>
        {#each lastWord.kanji as kanji (kanji.char)}
          <p class="last-word-kanji">
            <span class="jp">{kanji.char}</span>
            {#if kanji.han} - <span class="han">{kanji.han}</span>{/if}
          </p>
        {/each}
      {/if}
    </div>
  {/if}

  {#if reveal}
    <section class="card reveal">
      {#if reveal.han}
        <p class="han-big">{reveal.han}</p>
      {/if}
      <h3>{$t('reviews.correctAnswer')}</h3>
      <p class="jp correct-answer">{reveal.correct}</p>
      {#if reveal.vi}
        <p class="vi-meaning">{reveal.vi}</p>
      {/if}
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

  .verdict {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.85rem 0 0;
    font-size: 1.6rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .verdict.ok {
    color: var(--ok);
  }

  .verdict.bad {
    color: var(--accent);
  }

  .verdict-mark {
    font-size: 1.8rem;
  }

  .verdict-detail {
    margin: 0.15rem 0 0;
    color: var(--text);
    font-size: 1rem;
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

  .field-error {
    margin: 0.5rem 0 0;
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
    margin: 0.75rem 0 0;
    font-size: 1.1rem;
    line-height: 1.45;
  }

  .last-word p {
    margin: 0;
  }

  .last-word .meaning {
    color: var(--text);
  }

  .last-word-label {
    margin-top: 0.35rem !important;
    font-size: 0.85rem;
    letter-spacing: 0.04em;
    color: var(--muted);
  }

  .last-word-kanji .jp {
    font-size: 1.25rem;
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
