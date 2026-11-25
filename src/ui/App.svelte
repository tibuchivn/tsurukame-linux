<script lang="ts">
  import { api } from './api'
  import Dashboard from './Dashboard.svelte'
  import Login from './Login.svelte'

  export let demo = false
  export let loggedIn = false

  async function logout(): Promise<void> {
    try {
      await api.logout()
    } finally {
      loggedIn = false
    }
  }
</script>

<main>
  {#if loggedIn}
    <Dashboard {demo} onLogout={logout} />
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
