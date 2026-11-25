<script lang="ts">
  import { api } from './api'
  import Dashboard from './Dashboard.svelte'
  import Lessons from './Lessons.svelte'
  import Login from './Login.svelte'
  import Reviews from './Reviews.svelte'
  import SubjectDetail from './SubjectDetail.svelte'

  export let demo = false
  export let loggedIn = false
  export let offline = false

  let view: 'dashboard' | 'lessons' | 'reviews' | 'subject' = 'dashboard'
  let subjectId = 0

  function openSubject(id: number): void {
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
    {:else if view === 'subject'}
      <SubjectDetail {subjectId} onBack={() => (view = 'dashboard')} />
    {:else}
      <Dashboard
        {demo}
        {offline}
        onLogout={logout}
        onOpenLessons={() => (view = 'lessons')}
        onOpenReviews={() => (view = 'reviews')}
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
