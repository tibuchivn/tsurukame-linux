<script lang="ts">
  export let demo = false
  export let onLoggedIn: () => void

  let token = ''
  let error = ''
  let busy = false

  async function submit(): Promise<void> {
    busy = true
    error = ''
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const body = await response.json()
      if (!response.ok) {
        error = body.error ?? 'Đăng nhập thất bại'
        return
      }
      onLoggedIn()
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    } finally {
      busy = false
    }
  }
</script>

<section class="card">
  <h1>Tsurukame <span class="muted">cho Linux</span></h1>
  <p class="muted">
    Ứng dụng WaniKani không chính thức. Cần API token của chính bạn
    (wanikani.com → Settings → API Tokens).
  </p>

  {#if demo}
    <p class="demo">Đang chạy chế độ demo với dữ liệu mẫu — không gọi API thật.</p>
  {/if}

  <form on:submit|preventDefault={submit}>
    <label for="token">API token</label>
    <input id="token" type="password" bind:value={token} placeholder="00000000-0000-0000-0000-000000000000" autocomplete="off" />
    {#if error}
      <p class="error">{error}</p>
    {/if}
    <button type="submit" disabled={busy || (!demo && token.trim() === '')}>
      {busy ? 'Đang kiểm tra…' : 'Đăng nhập'}
    </button>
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

  .demo {
    color: var(--warn);
    margin: 0.5rem 0 0;
  }
</style>
