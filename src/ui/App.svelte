<script lang="ts">
  import { api } from './api'
  import Dashboard from './Dashboard.svelte'
  import Lessons from './Lessons.svelte'
  import Login from './Login.svelte'

  export let demo = false
  export let loggedIn = false

  let view: 'dashboard' | 'lessons' = 'dashboard'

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
      <Lessons onBack={() => (view = 'dashboard')} />
    {:else}
      <Dashboard {demo} onLogout={logout} onOpenLessons={() => (view = 'lessons')} />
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
