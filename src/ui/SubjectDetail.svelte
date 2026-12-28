<script lang="ts">
  import { onMount } from 'svelte'

  import { errorMessage, api, type FormattedSegment, type SubjectDetail } from './api'
  import { locale, t, tt } from './i18n'

  export let subjectId: number
  export let onBack: () => void

  let detail: SubjectDetail | null = null
  let error = ''

  let blurSentences = true
  /** Mazii integration: Hán Việt + Vietnamese senses, off by default in Settings. */
  let maziiOn = false
  let viMeaning: string | null = null
  let revealed = new Set<number>()
  let noteDraft = ''
  let synonymsDraft = ''
  let savingNote = false
  let noteStatus = ''

  onMount(async () => {
    try {
      const settings = await api.settings()
      blurSentences = settings.blurContextSentences
      maziiOn = settings.maziiIntegration
      document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
    } catch {
      // Settings are optional here.
    }
    await load()
  })

  function reveal(position: number): void {
    revealed = new Set(revealed).add(position)
  }

  async function saveNote(): Promise<void> {
    savingNote = true
    noteStatus = ''
    try {
      const saved = await api.saveStudyMaterials({
        subjectId,
        meaningNote: noteDraft,
        meaningSynonyms: synonymsDraft
          .split(',')
          .map((synonym) => synonym.trim())
          .filter((synonym) => synonym !== ''),
      })
      noteStatus = tt('common.saved')
      if (detail !== null) {
        detail = {
          ...detail,
          studyMaterials: {
            meaningNote: saved.meaningNote,
            readingNote: detail.studyMaterials?.readingNote,
            meaningSynonyms: saved.meaningSynonyms,
            hidden: detail.studyMaterials?.hidden ?? false,
          },
        }
      }
    } catch (caught) {
      noteStatus = errorMessage(caught)
    } finally {
      savingNote = false
    }
  }

  let hanViet: string | null = null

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

  async function load(): Promise<void> {
    try {
      detail = await api.subject(subjectId)
      void loadHanViet(detail.japanese)
      noteDraft = detail.studyMaterials?.meaningNote ?? ''
      synonymsDraft = (detail.studyMaterials?.meaningSynonyms ?? []).join(', ')
    } catch (caught) {
      error = errorMessage(caught)
    }
  }

  function relative(epochSeconds?: number): string {
    if (epochSeconds === undefined) {
      return '—'
    }
    const delta = epochSeconds - Math.trunc(Date.now() / 1000)
    const abs = Math.abs(delta)
    const units: Array<[number, string]> = [
      [86_400, 'unit.day'],
      [3_600, 'unit.hour'],
      [60, 'unit.minute'],
    ]
    for (const [size, unitKey] of units) {
      if (abs >= size) {
        return tt(delta < 0 ? 'relative.ago' : 'relative.in', {
          value: Math.round(abs / size),
          unit: tt(unitKey),
        })
      }
    }
    return tt(delta < 0 ? 'relative.now' : 'relative.seconds')
  }

  function renderSegments(segments: FormattedSegment[]): Array<{ text: string; classes: string }> {
    return segments.map((segment) => ({
      text: segment.text,
      classes: segment.formats.join(' '),
    }))
  }
</script>

<header>
  <div>
    <h1>{detail ? `${detail.japanese || detail.slug} · ${detail.meanings[0] ?? ''}` : '…'}</h1>
    <p class="muted">
      {#if detail}
        {detail.type} · {$t('common.level')} {detail.level}
        {#if detail.assignment}· {$t(`stage.${detail.assignment.srsStage}`)}{/if}
        {#if hanViet}· <span class="hanviet-inline">{hanViet}</span>{/if}
      {:else}
        {$t('common.loading')}
      {/if}
    </p>
  </div>
  <button class="secondary" on:click={onBack}>{$t('common.back')}</button>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if detail}
  <section class="card hero-card">
    <p class="jp hero">
      {#if detail.type === 'radical' && detail.characterImageUrl && !detail.japanese}
        <img src={detail.characterImageUrl} alt={detail.meanings[0] ?? ''} />
      {:else}
        {detail.japanese}
      {/if}
    </p>
    <div>
      <h2>{detail.meanings.join(', ')}</h2>
      {#if viMeaning}
        <p class="vi-meaning">{viMeaning}</p>
      {/if}
      {#if detail.primaryReadings.length > 0 || detail.alternateReadings.length > 0}
        <p class="jp readings">
          {detail.primaryReadings.join('、')}
          {#if detail.alternateReadings.length > 0}
            <span class="muted">（{detail.alternateReadings.join('、')}）</span>
          {/if}
        </p>
      {/if}
      {#if hanViet}
        <p class="hanviet">{hanViet}</p>
      {/if}
      {#if detail.partsOfSpeech.length > 0}
        <p class="muted">{detail.partsOfSpeech.join(' · ')}</p>
      {/if}
    </div>
  </section>

  {#if detail.assignment}
    <section class="card">
      <h3>SRS</h3>
      <p>
        <span class="badge">{$t(`stage.${detail.assignment.srsStage}`)}</span>
        {#if detail.assignment.isLessonStage}
          <span class="muted">· {$t('detail.notLearned')}</span>
        {:else if detail.assignment.isBurned}
          <span class="muted">· {$t('detail.burned')}</span>
        {:else}
          <span class="muted">· {$t('detail.nextReview', { when: relative(detail.assignment.availableAt) })}</span>
        {/if}
      </p>
    </section>
  {/if}

  {#if detail.meaningMnemonic.length > 0}
    <section class="card">
      <h3>{$t('detail.meaningMnemonic')}</h3>
      <p class="mnemonic">
        {#each renderSegments(detail.meaningMnemonic) as segment}
          <span class={segment.classes}>{segment.text}</span>
        {/each}
      </p>
      {#if detail.meaningHint}
        <p class="muted">{detail.meaningHint}</p>
      {/if}
    </section>
  {/if}

  {#if detail.readingMnemonic.length > 0}
    <section class="card">
      <h3>{$t('detail.readingMnemonic')}</h3>
      <p class="mnemonic">
        {#each renderSegments(detail.readingMnemonic) as segment}
          <span class={segment.classes}>{segment.text}</span>
        {/each}
      </p>
      {#if detail.readingHint}
        <p class="muted">{detail.readingHint}</p>
      {/if}
    </section>
  {/if}

  {#if detail.audio.length > 0}
    <section class="card">
      <h3>Audio</h3>
      {#each detail.audio.slice(0, 4) as audio}
        <audio controls src={audio.url}></audio>
      {/each}
    </section>
  {/if}

  {#if detail.contextSentences.length > 0}
    <section class="card">
      <h3>{$t('detail.sentences')}</h3>
      <ul class="sentences">
        {#each detail.contextSentences as sentence, position}
          <li
            class:blurred={blurSentences && !revealed.has(position)}
            role="button"
            tabindex="0"
            on:click={() => reveal(position)}
            on:keydown={(event) => event.key === 'Enter' && reveal(position)}
          >
            <p class="jp">{sentence.ja}</p>
            <p class="muted">{sentence.en}</p>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if detail.components.length > 0 || detail.amalgamations.length > 0}
    <section class="card">
      <h3>{$t('detail.components')}</h3>
      {#if detail.components.length > 0}
        <p class="muted">{$t('detail.madeFrom')}</p>
        <ul class="chips">
          {#each detail.components as part}
            <li><span class="jp">{part.japanese}</span> {part.meaning}</li>
          {/each}
        </ul>
      {/if}
      {#if detail.amalgamations.length > 0}
        <p class="muted">{$t('detail.usedIn')}</p>
        <ul class="chips">
          {#each detail.amalgamations.slice(0, 12) as part}
            <li><span class="jp">{part.japanese}</span> {part.meaning}</li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  <section class="card">
    <h3>{$t('detail.notes')}</h3>
    <label class="field">
      <span class="muted">{$t('detail.noteLabel')}</span>
      <textarea rows="3" bind:value={noteDraft} placeholder={$t('detail.notePlaceholder')}></textarea>
    </label>
    <label class="field">
      <span class="muted">{$t('detail.synonymsLabel')}</span>
      <input bind:value={synonymsDraft} placeholder={$t('detail.synonymsPlaceholder')} />
    </label>
    <div class="row">
      <button on:click={saveNote} disabled={savingNote}>{$t('detail.saveNote')}</button>
      {#if noteStatus}<span class="muted">{noteStatus}</span>{/if}
    </div>
    {#if detail.studyMaterials?.readingNote}
      <p class="muted">{$t('detail.readingNote')}: {detail.studyMaterials.readingNote}</p>
    {/if}
  </section>
{/if}

<style>
  .hanviet-inline {
    letter-spacing: 0.08em;
    color: var(--text);
  }

  .hanviet {
    margin: 0.1rem 0;
    font-size: 1.05rem;
    letter-spacing: 0.08em;
    color: var(--muted);
  }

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
    margin: 0 0 0.25rem;
  }

  h3 {
    margin: 0 0 0.75rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  section.card + section.card {
    margin-top: 0.85rem;
  }

  .hero-card {
    display: flex;
    gap: 1.25rem;
    align-items: center;
  }

  .hero {
    font-size: calc(4rem * var(--jp-scale, 1));
    margin: 0;
    line-height: 1;
  }

  .hero img {
    width: 92px;
    height: 92px;
  }

  .readings {
    font-size: 1.15rem;
    margin: 0.2rem 0;
  }

  .badge {
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: var(--panel-2);
    font-size: 0.8rem;
  }

  .mnemonic {
    line-height: 1.6;
    margin: 0;
  }

  .mnemonic :global(.kanji) {
    color: #ff4b8b;
  }

  .mnemonic :global(.radical) {
    color: #6fc3ff;
  }

  .mnemonic :global(.vocabulary) {
    color: #35c07a;
  }

  .mnemonic :global(.reading) {
    color: #f0b429;
  }

  .mnemonic :global(.japanese) {
    font-family: 'Noto Serif JP', serif;
  }

  .mnemonic :global(.bold) {
    font-weight: 700;
  }

  .mnemonic :global(.italic) {
    font-style: italic;
  }

  .mnemonic :global(.link) {
    color: var(--accent);
    text-decoration: underline;
  }

  .sentences {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }

  .field {
    display: block;
    margin-bottom: 0.6rem;
  }

  .field span {
    display: block;
    font-size: 0.8rem;
    margin-bottom: 0.25rem;
  }

  textarea {
    font: inherit;
    width: 100%;
    border-radius: 8px;
    border: 1px solid #343a46;
    background: #12141a;
    color: var(--text);
    padding: 0.5rem 0.7rem;
    resize: vertical;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.7rem;
  }

  .sentences li.blurred p {
    filter: blur(5px);
    cursor: pointer;
    user-select: none;
  }

  .sentences p {
    margin: 0.1rem 0;
  }

  .chips {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0;
    margin: 0.25rem 0 0.75rem;
  }

  .chips li {
    background: var(--panel-2);
    border-radius: 8px;
    padding: 0.35rem 0.6rem;
    font-size: 0.9rem;
  }

  audio {
    width: 100%;
    max-width: 320px;
    margin-bottom: 0.5rem;
    display: block;
  }
</style>
