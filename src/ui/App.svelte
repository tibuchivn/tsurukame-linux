<script lang="ts">
  import { onMount } from 'svelte'

  import { api, type SyncProgress } from './api'
  import Browse from './Browse.svelte'
  import Dashboard from './Dashboard.svelte'
  import Lessons from './Lessons.svelte'
  import Login from './Login.svelte'
  import Reviews from './Reviews.svelte'
  import Settings from './Settings.svelte'
  import { setLocale, t } from './i18n'
  import Stats from './Stats.svelte'
  import SubjectDetail from './SubjectDetail.svelte'

  export let demo = false
  export let loggedIn = false
  export let offline = false
  let syncing: SyncProgress | undefined = undefined

  /**
   * The sidecar restores the remembered token by itself at startup, so a window that
   * opened while that was still running flips to the app without asking for a token.
   */
  onMount(() => {
    if (loggedIn) {
      void applySettings()
      return
    }

    const timer = setInterval(async () => {
      try {
        const state = await api.state()
        syncing = state.syncing
        if (state.loggedIn) {
          clearInterval(timer)
          loggedIn = true
          offline = state.offline ?? false
          await applySettings()
        }
      } catch {
        // Sidecar busy or not up yet; keep polling.
      }
    }, 800)

    return () => clearInterval(timer)
  })

  /** Keeps the saved language/scale after an automatic or manual login. */
  async function applySettings(): Promise<void> {
    try {
      const settings = await api.settings()
      document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
      setLocale(settings.uiLocale)
    } catch {
      // Non-fatal: the screens fetch settings again themselves.
    }
  }

  type View = 'dashboard' | 'lessons' | 'reviews' | 'subject' | 'settings' | 'browse' | 'stats'

  let view: View = 'dashboard'
  let subjectId = 0
  let previousView: View = 'dashboard'

  function openSubject(id: number): void {
    if (view !== 'subject') {
      previousView = view
    }
    subjectId = id
    view = 'subject'
  }

  async function logout(): Promise<void> {
    try {
      await api.logout()
    } finally {
      loggedIn = false
      view = 'dashboard'
    }
  }
</script>

<main>
  {#if loggedIn}
    {#if view === 'lessons'}
      <Lessons onBack={() => (view = 'dashboard')} onOpenSubject={openSubject} />
    {:else if view === 'reviews'}
      <Reviews onBack={() => (view = 'dashboard')} />
    {:else if view === 'settings'}
      <Settings onBack={() => (view = 'dashboard')} />
    {:else if view === 'stats'}
      <Stats onBack={() => (view = 'dashboard')} />
    {:else if view === 'browse'}
      <Browse onBack={() => (view = 'dashboard')} onOpenSubject={openSubject} />
    {:else if view === 'subject'}
      <SubjectDetail {subjectId} onBack={() => (view = previousView)} />
    {:else}
      <Dashboard
        {demo}
        {offline}
        onLogout={logout}
        onOpenLessons={() => (view = 'lessons')}
        onOpenReviews={() => (view = 'reviews')}
        onOpenSettings={() => (view = 'settings')}
        onOpenStats={() => (view = 'stats')}
        onOpenBrowse={() => (view = 'browse')}
        onOpenSubject={openSubject}
      />
    {/if}
  {:else if syncing?.active}
    <section class="card boot">
      <h2>{$t('boot.title')}</h2>
      <p class="muted">{$t('boot.progress')}</p>
      <p class="muted">
        {#if syncing.phase === 'subjects'}
          {$t('sync.subjects', { done: syncing.done, total: syncing.total })}
        {:else if syncing.phase === 'assignments'}
          {$t('sync.assignments', { done: syncing.done, total: syncing.total })}
        {:else if syncing.phase === 'study-materials'}
          {$t('sync.studyMaterials', { done: syncing.done, total: syncing.total })}
        {:else}
          {$t('sync.saving')}
        {/if}
      </p>
    </section>
  {:else}
    <Login {demo} onLoggedIn={() => (loggedIn = true)} />
  {/if}
</main>

<style>
  main {
    max-width: 880px;
    margin: 0 auto;
    padding: 2rem 1.25rem 4rem;
  }
</style>
