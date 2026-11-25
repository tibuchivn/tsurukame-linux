<script lang="ts">
  import { api } from './api'
import { t } from './i18n'

  export let demo = false
  export let onLoggedIn: () => void

  let token = ''
  let error = ''
  let busy = false
  let syncText = ''

  function describeSync(phase: string, done: number, total: number): string {
    if (phase === 'subjects') {
      return $t('sync.subjects', { done, total })
    }
    if (phase === 'assignments') {
      return $t('sync.assignments', { done, total })
    }
    if (phase === 'study-materials') {
      return $t('sync.studyMaterials', { done, total })
    }
    if (phase === 'subjects-save') {
      return $t('sync.saving')
    }
    return $t('sync.starting')
  }

  async function submit(): Promise<void> {
    busy = true
    error = ''
    syncText = $t('sync.starting')
    // The first sync downloads the whole catalogue, so keep the user informed
    // instead of leaving a frozen "Checking…" label on screen.
    const poll = setInterval(async () => {
      try {
        const state = await api.state()
        if (state.syncing?.active === true) {
          syncText = describeSync(state.syncing.phase, state.syncing.done, state.syncing.total)
        }
      } catch {
        // The sidecar is busy; try again on the next tick.
      }
    }, 600)

    try {
      await api.login(token)
      onLoggedIn()
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    } finally {
      clearInterval(poll)
      syncText = ''
      busy = false
    }
  }
</script>

<section class="card">
  <h1>Tsurukame <span class="muted">{$t('login.forLinux')}</span></h1>
  <p class="muted">{$t('login.tagline')} (wanikani.com → Settings → API Tokens).</p>

  {#if demo}
    <p class="demo">{$t('login.demo')}</p>
  {/if}

  <form on:submit|preventDefault={submit}>
    <label for="token">API token</label>
    <input id="token" type="password" bind:value={token} placeholder="00000000-0000-0000-0000-000000000000" autocomplete="off" />
    {#if error}
      <p class="error">{error}</p>
    {/if}
    <button type="submit" disabled={busy || (!demo && token.trim() === '')}>
      {busy ? $t('login.checking') : $t('login.submit')}
    </button>
    {#if busy && syncText}
      <p class="muted sync">{$t('sync.title')} {syncText}</p>
    {/if}
  </form>
</section>

<style>
  h1 {
    margin: 0 0 0.35rem;
    font-size: 1.6rem;
  }

  label {
    display: block;
    margin: 1rem 0 0.4rem;
    font-size: 0.85rem;
    color: var(--muted);
  }

  button {
    margin-top: 0.9rem;
    width: 100%;
  }

  .sync {
    margin: 0.6rem 0 0;
    font-variant-numeric: tabular-nums;
  }

  .demo {
    color: var(--warn);
    margin: 0.5rem 0 0;
  }
</style>
