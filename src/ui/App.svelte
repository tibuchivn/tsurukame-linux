<script lang="ts">
  import { api } from './api'
  import Browse from './Browse.svelte'
  import Dashboard from './Dashboard.svelte'
  import Lessons from './Lessons.svelte'
  import Login from './Login.svelte'
  import Reviews from './Reviews.svelte'
  import Settings from './Settings.svelte'
  import Stats from './Stats.svelte'
  import SubjectDetail from './SubjectDetail.svelte'

  export let demo = false
  export let loggedIn = false
  export let offline = false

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
