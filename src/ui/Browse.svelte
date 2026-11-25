<script lang="ts">
  import { onMount } from 'svelte'

  import { api, type BrowseEntry } from './api'
  import { t } from './i18n'

  export let onBack: () => void
  export let onOpenSubject: (subjectId: number) => void

  let query = ''
  let level = ''
  let items: BrowseEntry[] = []
  let error = ''
  let busy = false
  let timer: ReturnType<typeof setTimeout> | undefined

  onMount(search)

  async function search(): Promise<void> {
    busy = true
    error = ''
    try {
      const parsedLevel = level === '' ? undefined : Number(level)
      const result = await api.browse(query, Number.isInteger(parsedLevel) ? parsedLevel : undefined)
      items = result.items
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    } finally {
      busy = false
    }
  }

  function onInput(): void {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => void search(), 180)
  }
</script>

<header>
  <div>
    <h1>{$t('browse.title')}</h1>
    <p class="muted">{$t('browse.results', { count: items.length })}</p>
  </div>
  <button class="secondary" on:click={onBack}>{$t('common.back')}</button>
</header>

<section class="card filters">
  <input
    placeholder={$t('browse.placeholder')}
    bind:value={query}
    on:input={onInput}
    autocomplete="off"
  />
  <select bind:value={level} on:change={() => void search()}>
    <option value="">{$t('browse.allLevels')}</option>
    {#each Array.from({ length: 60 }, (_, index) => index + 1) as levelNumber}
      <option value={levelNumber}>{$t('browse.levelOption', { level: levelNumber })}</option>
    {/each}
  </select>
</section>

{#if error}
  <p class="error">{error}</p>
{/if}

<section class="card">
  {#if items.length === 0}
    <p class="muted">{$t(busy ? 'browse.searching' : 'browse.empty')}</p>
  {:else}
    <ul class="results">
      {#each items as entry}
        <li
          class="clickable"
          role="button"
          tabindex="0"
          on:click={() => onOpenSubject(entry.subjectId)}
          on:keydown={(event) => event.key === 'Enter' && onOpenSubject(entry.subjectId)}
        >
          <span class="jp glyph">{entry.japanese || entry.primaryMeaning.slice(0, 1)}</span>
          <span>
            <strong>{entry.primaryMeaning}</strong>
            {#if entry.primaryReading}
              <span class="muted jp"> · {entry.primaryReading}</span>
            {/if}
            <br />
            <span class="muted">
              L{entry.level} · {entry.type}
              {#if entry.srsStage !== undefined}· {$t(`stage.${entry.srsStage}`)}{/if}
            </span>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>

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

  .filters {
    display: flex;
    gap: 0.6rem;
    margin-bottom: 0.85rem;
  }

  .filters input {
    flex: 1;
  }

  select {
    font: inherit;
    background: #12141a;
    color: var(--text);
    border: 1px solid #343a46;
    border-radius: 8px;
    padding: 0.6rem 0.5rem;
  }

  .results {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }

  .results li {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    background: var(--panel-2);
    border-radius: 10px;
    padding: 0.55rem 0.8rem;
    cursor: pointer;
  }

  .results li:hover {
    background: #2d323d;
  }

  .glyph {
    font-size: 1.6rem;
    min-width: 2.2rem;
    text-align: center;
  }
</style>
