<script context="module" lang="ts">
  /** Refresh from WaniKani once per app run, on the first dashboard we show. */
  let autoRefreshed = false
</script>

<script lang="ts">
  import { onMount } from 'svelte'

  import { errorMessage, api, type DashboardData, type ForecastEntry, type QueueEntry } from './api'
  import { localeTag, t, tt } from './i18n'

  export let demo = false
  export let offline = false
  export let onLogout: () => Promise<void>
  export let onOpenLessons: () => void
  export let onOpenReviews: () => void
  export let onOpenSettings: () => void
  export let onOpenStats: () => void
  export let onOpenBrowse: () => void
  export let onOpenSubject: (subjectId: number) => void

  let dashboard: DashboardData | null = null
  let queue: QueueEntry[] = []
  let queueKind: 'reviews' | 'lessons' = 'reviews'
  let error = ''
  let busy = false
  let syncing = false

  onMount(async () => {
    await load()
    // Pull fresh numbers from WaniKani by itself the first time the dashboard shows up;
    // afterwards the Refresh button (and returning to this screen) stays a cheap re-read.
    if (!demo && !autoRefreshed) {
      autoRefreshed = true
      void refresh(false)
    }
  })

  /** Re-reads the dashboard from the local cache. */
  async function load(): Promise<void> {
    busy = true
    error = ''
    try {
      dashboard = await api.dashboard()
    } catch (caught) {
      error = errorMessage(caught)
    } finally {
      busy = false
    }
  }

  /**
   * The Refresh action: sync with WaniKani (assignments, study materials, subjects), then
   * redraw. When the network is down the cached numbers stay and only a manual press
   * reports the error — the automatic run at start-up stays quiet.
   */
  async function refresh(manual = true): Promise<void> {
    if (syncing) {
      return
    }
    syncing = true
    try {
      await api.sync()
    } catch (caught) {
      if (manual) {
        error = errorMessage(caught)
      }
    } finally {
      syncing = false
    }
    await load()
  }

  interface ForecastChart {
    bars: Array<{
      x: number
      y: number
      w: number
      h: number
      cx: number
      label: string
      count: number
    }>
    points: Array<{ x: number; y: number; total: number }>
    line: string
  }

  const CHART = { width: 760, height: 150, left: 16, right: 16, top: 26, bottom: 28 }

  /**
   * Geometry for the forecast chart: one bar per hour (reviews opening at that hour) and a
   * line through the running totals. Kept in a function so the SVG can be redrawn when the
   * locale changes (the hour labels).
   */
  function buildChart(rows: ForecastEntry[], tag: string): ForecastChart {
    if (rows.length === 0) {
      return { bars: [], points: [], line: '' }
    }
    const plotWidth = CHART.width - CHART.left - CHART.right
    const plotHeight = CHART.height - CHART.top - CHART.bottom
    const baseline = CHART.top + plotHeight
    const maxCount = Math.max(...rows.map((row) => row.count), 1)
    const maxTotal = Math.max(...rows.map((row) => row.total), 1)
    const slot = plotWidth / rows.length
    const barWidth = Math.min(46, Math.max(15, slot * 0.52))
    // Bars live in the lower half so the running-total line keeps its own space above.
    const barArea = plotHeight * 0.52
    const bars: ForecastChart['bars'] = []
    const points: ForecastChart['points'] = []
    for (const [index, row] of rows.entries()) {
      const cx = CHART.left + slot * (index + 0.5)
      // Never shorter than 20px: the '+N' label sits inside the bar.
      const barHeight = Math.max(20, (row.count / maxCount) * barArea)
      bars.push({
        x: cx - barWidth / 2,
        y: baseline - barHeight,
        w: barWidth,
        h: barHeight,
        cx,
        label: new Date(row.at * 1000).toLocaleTimeString(tag, { hour: 'numeric' }),
        count: row.count,
      })
      points.push({ x: cx, y: baseline - (row.total / maxTotal) * plotHeight, total: row.total })
    }
    return { bars, points, line: points.map((point) => `${point.x},${point.y}`).join(' ') }
  }

  $: chart = buildChart(dashboard?.forecast ?? [], $localeTag)

  function relative(epochMs: number): string {
    const delta = Math.trunc(epochMs / 1000) - Math.trunc(Date.now() / 1000)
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

  async function loadQueue(kind: 'reviews' | 'lessons'): Promise<void> {
    try {
      const result = await api.queue(kind)
      queue = result.items
      queueKind = kind
    } catch (caught) {
      error = errorMessage(caught)
    }
  }
</script>

<header>
  <div>
    <h1>{dashboard?.username ?? '…'}</h1>
    <p class="muted">
      {$t('common.level')} {dashboard?.level ?? '—'} · {$t(demo ? 'dashboard.demoData' : 'dashboard.api')}
      {#if offline}<span class="badge offline">{$t('dashboard.offline')}</span>{/if}
    </p>
  </div>
  <div class="actions">
    <button class="secondary" on:click={onOpenStats}>{$t('dashboard.stats')}</button>
    <button class="secondary" on:click={onOpenBrowse}>{$t('dashboard.browse')}</button>
    <button class="secondary" on:click={onOpenSettings}>{$t('dashboard.settings')}</button>
    <button class="secondary" on:click={() => refresh()} disabled={busy || syncing}>
      {$t('common.refresh')}
    </button>
    <button class="secondary" on:click={onLogout}>{$t('dashboard.logout')}</button>
  </div>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if dashboard}
  <section class="stats">
    <article class="card">
      <h2>{dashboard.reviewsAvailable}</h2>
      <p class="muted">{$t('dashboard.reviews')}</p>
      <button on:click={onOpenReviews}>{$t('dashboard.queueReviews')}</button>
    </article>
    <article class="card">
      <h2>{dashboard.lessonsAvailable}</h2>
      <p class="muted">{$t('dashboard.lessons')}</p>
      <button on:click={onOpenLessons}>{$t('dashboard.queueLessons')}</button>
    </article>
    <article class="card">
      <h2>{dashboard.burnedCount}</h2>
      <p class="muted">{$t('dashboard.burned')}</p>
    </article>
  </section>

  <section class="card">
    <h3>{$t('dashboard.srs')}</h3>
    <ul class="stages">
      {#each dashboard.stageCounts as row}
        <li>
          <span class="badge stage-{row.stage}">{$t(`stage.${row.stage}`)}</span>
          <span class="muted">{row.count}</span>
        </li>
      {/each}
    </ul>
  </section>

  <section class="card">
    <h3>{$t('dashboard.forecast')}</h3>
    {#if !dashboard.forecast || dashboard.forecast.length === 0}
      <p class="muted">{$t('dashboard.forecastEmpty')}</p>
    {:else}
      <svg
        class="forecast-chart"
        viewBox="0 0 {CHART.width} {CHART.height}"
        role="img"
        aria-label={$t('dashboard.forecast')}
      >
        <line
          class="forecast-base"
          x1={CHART.left}
          y1={CHART.height - CHART.bottom}
          x2={CHART.width - CHART.right}
          y2={CHART.height - CHART.bottom}
        />
        {#each chart.bars as bar}
          <rect class="forecast-bar" x={bar.x} y={bar.y} width={bar.w} height={bar.h} rx="5" />
          <text class="forecast-bar-count" x={bar.cx} y={bar.y + 15} text-anchor="middle">
            +{bar.count}
          </text>
          <text class="forecast-axis" x={bar.cx} y={CHART.height - 8} text-anchor="middle">
            {bar.label}
          </text>
        {/each}
        {#if chart.points.length > 1}
          <polyline class="forecast-line" points={chart.line} />
        {/if}
        {#each chart.points as point}
          <circle class="forecast-dot" cx={point.x} cy={point.y} r="4" />
          <text class="forecast-total" x={point.x} y={point.y - 10} text-anchor="middle">
            {point.total}
          </text>
        {/each}
      </svg>
    {/if}
  </section>

  <section class="card">
    <h3>{$t('dashboard.recentMistakes')}</h3>
    {#if dashboard.recentMistakes.length === 0}
      <p class="muted">{$t('dashboard.noMistakes')}</p>
    {:else}
      <ul class="subjects">
        {#each dashboard.recentMistakes as mistake}
          <li
            class="clickable"
            role="button"
            tabindex="0"
            on:click={() => onOpenSubject(mistake.subjectId)}
            on:keydown={(event) => event.key === 'Enter' && onOpenSubject(mistake.subjectId)}
          >
            <span class="jp glyph">{mistake.japanese}</span>
            <span>
              <strong>{mistake.primaryMeaning}</strong>
              {#if mistake.primaryReading}
                <span class="muted jp"> · {mistake.primaryReading}</span>
              {/if}
              <br />
              <span class="muted">
                <span class="missed">
                  {$t(mistake.task === 'meaning' ? 'dashboard.missedMeaning' : 'dashboard.missedReading')}
                </span>
                {#if mistake.answer}
                  “{mistake.answer}”
                {/if}
                · {relative(mistake.at)} · {$t(`stage.${mistake.srsStage}`)} · {mistake.type}
              </span>
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if queue.length > 0}
  <section class="card">
    <h3>
      {$t(queueKind === 'reviews' ? 'dashboard.queueReviews' : 'dashboard.queueLessons')} ({queue.length})
    </h3>
    <ol class="subjects">
      {#each queue as subject}
        <li>
          <span class="jp glyph">{subject.japanese}</span>
          <span>
            <strong>{subject.primaryMeaning}</strong>
            <br />
            <span class="muted">{$t(`stage.${subject.srsStage}`)} · {subject.type} · L{subject.level}</span>
          </span>
        </li>
      {/each}
    </ol>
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
    margin: 0;
    font-size: 2rem;
  }

  h3 {
    margin: 0 0 0.75rem;
    font-size: 0.95rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  .actions {
    display: flex;
    gap: 0.5rem;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.85rem;
    margin-bottom: 0.85rem;
  }

  .forecast-chart {
    display: block;
    width: 100%;
    height: auto;
    margin: 0 0 0.5rem;
    overflow: visible;
  }

  .forecast-base {
    stroke: var(--panel-2);
    stroke-width: 1.5;
  }

  .forecast-bar {
    fill: var(--accent);
    opacity: 0.85;
  }

  .forecast-line {
    fill: none;
    stroke: var(--ok);
    stroke-width: 3;
    stroke-linejoin: round;
    stroke-linecap: round;
  }

  .forecast-dot {
    fill: var(--ok);
    stroke: var(--panel);
    stroke-width: 2;
  }

  .forecast-bar-count {
    fill: #ffffff;
    font-size: 13px;
    font-weight: 700;
  }

  .forecast-axis {
    fill: var(--muted);
    font-size: 13px;
  }

  .forecast-total {
    fill: var(--text);
    font-size: 13px;
    font-weight: 600;
  }

  .stats .card p {
    margin: 0 0 0.75rem;
  }

  .stats button {
    width: 100%;
  }

  section.card + section.card {
    margin-top: 0.85rem;
  }

  .stages {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .stages li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .badge {
    padding: 0.25rem 0.5rem;
    border-radius: 999px;
    font-size: 0.78rem;
    background: var(--panel-2);
  }

  .badge.offline {
    margin-left: 0.4rem;
    color: #16181d;
    background: var(--warn);
    font-weight: 600;
  }

  .setting {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0;
    font-size: 0.92rem;
  }

  .setting .number {
    width: 4.5rem;
  }

  .stage-0 { color: #9aa3b2; }
  .stage-1, .stage-2, .stage-3, .stage-4 { color: #ff8ab0; }
  .stage-5, .stage-6 { color: #c39bff; }
  .stage-7 { color: #6fc3ff; }
  .stage-8 { color: #35c07a; }
  .stage-9 { color: #8b93a1; }

  .missed {
    color: var(--accent);
  }

  .subjects {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }

  .subjects li {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    background: var(--panel-2);
    border-radius: 10px;
    padding: 0.6rem 0.8rem;
  }

  .subjects li.clickable {
    cursor: pointer;
  }

  .subjects li.clickable:hover {
    background: #2d323d;
  }

  .glyph {
    font-size: 1.7rem;
    min-width: 2.4rem;
    text-align: center;
  }
</style>
