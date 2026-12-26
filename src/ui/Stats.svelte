<script lang="ts">
  import { onMount } from 'svelte'

  import { errorMessage, api, type Stats } from './api'
  import { localeTag, t } from './i18n'

  export let onBack: () => void

  let stats: Stats | null = null
  let error = ''

  onMount(async () => {
    try {
      stats = await api.stats()
    } catch (caught) {
      error = errorMessage(caught)
    }
  })

  /** Same locale-aware formatting for every timestamp on the page. */
  function formatWhen(epochSeconds: number, kind: 'date' | 'time' | 'full'): string {
    const date = new Date(epochSeconds * 1000)
    if (kind === 'date') {
      return date.toLocaleDateString($localeTag, { weekday: 'short', day: '2-digit', month: '2-digit' })
    }
    if (kind === 'time') {
      return date.toLocaleTimeString($localeTag, { hour: '2-digit', minute: '2-digit' })
    }
    return date.toLocaleString($localeTag, {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  function maxCount(buckets: { count: number }[]): number {
    return buckets.reduce((max, bucket) => Math.max(max, bucket.count), 0)
  }

  function barHeight(count: number, max: number): string {
    if (max === 0 || count === 0) {
      return '2px'
    }
    return `${Math.max(6, Math.round((count / max) * 100))}%`
  }

  const CATEGORY_COLORS: Record<string, string> = {
    apprentice: '#ff4b8b',
    guru: '#a86bff',
    master: '#4b8bff',
    enlightened: '#35c07a',
    burned: '#8a93a3',
  }
</script>

<header>
  <div>
    <h1>{$t('stats.title')}</h1>
    <p class="muted">
      {$t('stats.updated', {
        level: stats?.level ?? '—',
        time: stats ? formatWhen(stats.generatedAt, 'time') : '…',
      })}
    </p>
  </div>
  <button class="secondary" on:click={onBack}>{$t('common.back')}</button>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if stats}
  <section class="tiles">
    <div class="card tile">
      <span class="muted">{$t('stats.reviewsNow')}</span>
      <strong>{stats.reviewsAvailable}</strong>
    </div>
    <div class="card tile">
      <span class="muted">{$t('stats.lessonsLeft')}</span>
      <strong>{stats.lessonsAvailable}</strong>
    </div>
    <div class="card tile">
      <span class="muted">{$t('stats.burned')}</span>
      <strong>{stats.burnedCount}</strong>
    </div>
    <div class="card tile">
      <span class="muted">{$t('stats.opened')}</span>
      <strong>{stats.stageCounts.reduce((sum, entry) => sum + entry.count, 0)}</strong>
    </div>
  </section>

  <section class="card">
    <h3>{$t('stats.levelUp')}</h3>
    {#if stats.levelForecast.totalKanji === 0}
      <p class="muted">
        {$t('stats.noKanji', { level: stats.levelForecast.level })}
      </p>
    {:else}
      <p>
        {$t('stats.kanjiAtGuru', { level: stats.levelForecast.level })}
        <strong>{stats.levelForecast.passedKanji}/{stats.levelForecast.requiredKanji}</strong>
        <span class="muted">
          ({$t('stats.kanjiRequired', { total: stats.levelForecast.totalKanji })})
        </span>
      </p>
    {/if}
    {#if stats.levelForecast.totalKanji > 0}
      <div class="bar progress">
        <div
          class="fill"
          style={`width: ${Math.round(stats.levelForecast.progress * 100)}%`}
        ></div>
      </div>
    {/if}
    {#if stats.levelForecast.totalKanji > 0 && stats.levelForecast.readyToLevelUp}
      <p class="ok">{$t('stats.ready')}</p>
    {:else if stats.levelForecast.totalKanji > 0 && stats.levelForecast.projectedAt !== undefined}
      <p>
        {$t('stats.projected')} <strong>{formatWhen(stats.levelForecast.projectedAt, 'full')}</strong>
        <span class="muted">· {$t('stats.remaining', { count: stats.levelForecast.remainingKanji })}</span>
      </p>
    {:else if stats.levelForecast.totalKanji > 0}
      <p class="muted">
        {$t('stats.noSchedule', { count: stats.levelForecast.remainingKanji })}
      </p>
    {/if}
  </section>

  <section class="card">
    <h3>{$t('stats.distribution')}</h3>
    <ul class="stages">
      {#each stats.stageCounts as entry}
        <li>
          <span class="name">{$t(`stage.${entry.stage}`)}</span>
          <span class="track">
            <span
              class="fill"
              style={`width: ${barHeight(entry.count, maxCount(stats.stageCounts))}; background: ${
                CATEGORY_COLORS[entry.category] ?? 'var(--accent)'
              }`}
            ></span>
          </span>
          <span class="count">{entry.count}</span>
        </li>
      {/each}
      {#if stats.stageCounts.length === 0}
        <li class="muted">{$t('stats.empty')}</li>
      {/if}
    </ul>
    <p class="muted">
      Apprentice {stats.categoryCounts.apprentice ?? 0} · Guru {stats.categoryCounts.guru ?? 0} ·
      Master {stats.categoryCounts.master ?? 0} · Enlightened
      {stats.categoryCounts.enlightened ?? 0} · Burned {stats.categoryCounts.burned ?? 0}
    </p>
  </section>

  <section class="card">
    <h3>{$t('stats.hourly')}</h3>
    <div class="chart">
      {#each stats.hourly as bucket, index}
        <div class="column" title={`${formatWhen(bucket.start, 'time')} · ${bucket.count} mục`}>
          <span class="value">{bucket.count > 0 ? bucket.count : ''}</span>
          <span
            class="column-fill"
            style={`height: ${barHeight(bucket.count, maxCount(stats.hourly))}`}
          ></span>
          {#if index % 6 === 0}
            <span class="tick">{formatWhen(bucket.start, 'time')}</span>
          {/if}
        </div>
      {/each}
    </div>
  </section>

  <section class="card">
    <h3>{$t('stats.daily')}</h3>
    <div class="chart">
      {#each stats.daily as bucket}
        <div class="column wide" title={`${formatWhen(bucket.start, 'date')} · ${bucket.count} mục`}>
          <span class="value">{bucket.count > 0 ? bucket.count : ''}</span>
          <span
            class="column-fill"
            style={`height: ${barHeight(bucket.count, maxCount(stats.daily))}`}
          ></span>
          <span class="tick">{formatWhen(bucket.start, 'date')}</span>
        </div>
      {/each}
    </div>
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
    margin: 0 0 0.6rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  section.card + section.card,
  section.tiles + section.card {
    margin-top: 0.85rem;
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.7rem;
  }

  .tile {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .tile strong {
    font-size: 1.6rem;
    line-height: 1;
  }

  .bar {
    background: #12141a;
    border-radius: 999px;
    overflow: hidden;
    height: 0.6rem;
  }

  .bar.progress {
    margin: 0.5rem 0;
  }

  .fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }

  .stages {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.35rem;
  }

  .stages li {
    display: grid;
    grid-template-columns: 7rem 1fr 2.5rem;
    align-items: center;
    gap: 0.6rem;
    font-size: 0.88rem;
  }

  .stages .track {
    background: #12141a;
    border-radius: 999px;
    height: 0.55rem;
    display: block;
    overflow: hidden;
  }

  .stages .count {
    text-align: right;
    color: var(--muted);
  }

  .chart {
    display: flex;
    align-items: flex-end;
    gap: 0.25rem;
    height: 9rem;
  }

  .column {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    gap: 0.2rem;
    height: 100%;
    position: relative;
  }

  .column.wide {
    gap: 0.3rem;
  }

  .column-fill {
    width: 100%;
    border-radius: 4px 4px 0 0;
    background: linear-gradient(180deg, var(--accent), #7a2f52);
    min-height: 2px;
  }

  .value {
    font-size: 0.7rem;
    color: var(--muted);
    min-height: 0.9rem;
  }

  .tick {
    font-size: 0.65rem;
    color: var(--muted);
    white-space: nowrap;
    position: absolute;
    bottom: -1.1rem;
  }

  .chart {
    margin-bottom: 1.2rem;
  }

  .ok {
    color: var(--ok);
  }
</style>
