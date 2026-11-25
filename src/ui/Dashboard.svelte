<script lang="ts">
  import { onMount } from 'svelte'

  import { api, type AppSettings, type DashboardData, type QueueEntry } from './api'

  export let demo = false
  export let offline = false
  export let onLogout: () => Promise<void>
  export let onOpenLessons: () => void
  export let onOpenReviews: () => void
  export let onOpenSubject: (subjectId: number) => void

  let dashboard: DashboardData | null = null
  let settings: AppSettings | null = null
  let queue: QueueEntry[] = []
  let queueTitle = ''
  let error = ''
  let busy = false

  onMount(load)

  async function load(): Promise<void> {
    busy = true
    error = ''
    try {
      dashboard = await api.dashboard()
      settings = await api.settings()
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    } finally {
      busy = false
    }
  }

  async function saveSettings(partial: Partial<AppSettings>): Promise<void> {
    try {
      settings = await api.saveSettings(partial)
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
  }

  async function loadQueue(kind: 'reviews' | 'lessons'): Promise<void> {
    try {
      const result = await api.queue(kind)
      queue = result.items
      queueTitle = kind === 'reviews' ? 'Reviews' : 'Lessons'
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
  }
</script>

<header>
  <div>
    <h1>{dashboard?.username ?? '…'}</h1>
    <p class="muted">
      Level {dashboard?.level ?? '—'} · {demo ? 'demo data' : 'WaniKani API v2'}
      {#if offline}<span class="badge offline">offline</span>{/if}
    </p>
  </div>
  <div class="actions">
    <button class="secondary" on:click={load} disabled={busy}>Refresh</button>
    <button class="secondary" on:click={onLogout}>Đăng xuất</button>
  </div>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if dashboard}
  <section class="stats">
    <article class="card">
      <h2>{dashboard.reviewsAvailable}</h2>
      <p class="muted">reviews sẵn sàng</p>
      <button on:click={onOpenReviews}>Mở reviews</button>
    </article>
    <article class="card">
      <h2>{dashboard.lessonsAvailable}</h2>
      <p class="muted">lessons chưa học</p>
      <button on:click={onOpenLessons}>Mở lessons</button>
    </article>
    <article class="card">
      <h2>{dashboard.burnedCount}</h2>
      <p class="muted">đã burned</p>
    </article>
  </section>

  <section class="card">
    <h3>SRS stages</h3>
    <ul class="stages">
      {#each dashboard.stageCounts as row}
        <li>
          <span class="badge stage-{row.stage}">{row.name}</span>
          <span class="muted">{row.count}</span>
        </li>
      {/each}
    </ul>
  </section>

  <section class="card">
    <h3>Due now</h3>
    {#if dashboard.dueSubjects.length === 0}
      <p class="muted">Không có gì tới hạn.</p>
    {:else}
      <ul class="subjects">
        {#each dashboard.dueSubjects as subject}
          <li
            class="clickable"
            role="button"
            tabindex="0"
            on:click={() => onOpenSubject(subject.subjectId)}
            on:keydown={(event) => event.key === 'Enter' && onOpenSubject(subject.subjectId)}
          >
            <span class="jp glyph">{subject.japanese}</span>
            <span>
              <strong>{subject.primaryMeaning}</strong>
              {#if subject.primaryReading}
                <span class="muted jp"> · {subject.primaryReading}</span>
              {/if}
              <br />
              <span class="muted">{subject.stageName} · {subject.type} · L{subject.level}</span>
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if settings}
  <section class="card">
    <h3>Cài đặt</h3>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.showKanaOnlyVocab}
        on:change={(event) => saveSettings({ showKanaOnlyVocab: event.currentTarget.checked })}
      />
      Hiện kana-only vocabulary trong reviews/lessons
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.groupMeaningReading}
        on:change={(event) => saveSettings({ groupMeaningReading: event.currentTarget.checked })}
      />
      Hỏi nghĩa rồi reading liền nhau cho cùng một từ
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.prioritizeCurrentLevel}
        on:change={(event) => saveSettings({ prioritizeCurrentLevel: event.currentTarget.checked })}
      />
      Ưu tiên level hiện tại khi xếp lesson
    </label>
    <label class="setting">
      Số item mỗi lượt review
      <input
        class="number"
        type="number"
        min="1"
        max="10"
        value={settings.reviewBatchSize}
        on:change={(event) => saveSettings({ reviewBatchSize: Number(event.currentTarget.value) })}
      />
    </label>
    <p class="muted">Lưu ở $XDG_CONFIG_HOME/tsurukame/settings.json</p>
  </section>
{/if}

{#if queue.length > 0 || queueTitle !== ''}
  <section class="card">
    <h3>{queueTitle} queue ({queue.length})</h3>
    <ol class="subjects">
      {#each queue as subject}
        <li>
          <span class="jp glyph">{subject.japanese}</span>
          <span>
            <strong>{subject.primaryMeaning}</strong>
            <br />
            <span class="muted">{subject.stageName} · {subject.type} · L{subject.level}</span>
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
