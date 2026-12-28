<script lang="ts">
  import { onMount } from 'svelte'

  import { errorMessage, api, type AppSettings } from './api'
  import { isLocale, setLocale, t, tt } from './i18n'

  export let onBack: () => void

  let settings: AppSettings | null = null
  let error = ''
  let saved = ''

  onMount(async () => {
    try {
      settings = await api.settings()
    } catch (caught) {
      error = errorMessage(caught)
    }
  })

  async function update(partial: Partial<AppSettings>): Promise<void> {
    if (settings === null) {
      return
    }
    try {
      settings = await api.saveSettings(partial)
      if (typeof partial.fontSize === 'number') {
        document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
      }
      saved = tt('common.saved')
      setTimeout(() => (saved = ''), 1200)
    } catch (caught) {
      error = errorMessage(caught)
    }
  }

  function toggle(key: keyof AppSettings, event: Event): void {
    const target = event.currentTarget as HTMLInputElement
    void update({ [key]: target.checked } as Partial<AppSettings>)
  }

  function setReviewOrder(event: Event): void {
    const target = event.currentTarget as HTMLSelectElement
    void update({ reviewOrder: target.value === 'random' ? 'random' : 'level' })
  }

  function setNumber(key: keyof AppSettings, event: Event): void {
    const target = event.currentTarget as HTMLInputElement
    void update({ [key]: Number(target.value) } as Partial<AppSettings>)
  }

  function setLanguage(event: Event): void {
    const target = event.currentTarget as HTMLSelectElement
    const next = target.value
    if (!isLocale(next)) {
      return
    }
    // Apply before saving so the labels switch even if the write fails.
    setLocale(next)
    void update({ uiLocale: next })
  }
</script>

<header>
  <div>
    <h1>{$t('settings.title')}</h1>
    <p class="muted">
      {$t('settings.location')}{saved ? ` · ${saved}` : ''}
    </p>
  </div>
  <button class="secondary" on:click={onBack}>{$t('common.back')}</button>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if settings}
  <section class="card">
    <h3>{$t('settings.language')}</h3>
    <label class="setting">
      <select value={settings.uiLocale} on:change={setLanguage}>
        <option value="vi">{$t('settings.langVi')}</option>
        <option value="en">{$t('settings.langEn')}</option>
      </select>
    </label>
  </section>

  <section class="card">
    <h3>{$t('settings.lessons')}</h3>
    <label class="setting">
      <input type="checkbox" checked={settings.showKanaOnlyVocab} on:change={(e) => toggle('showKanaOnlyVocab', e)} />
      {$t('settings.showKanaOnly')}
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.prioritizeCurrentLevel}
        on:change={(e) => toggle('prioritizeCurrentLevel', e)}
      />
      {$t('settings.prioritizeLevel')}
    </label>
    <label class="setting">
      {$t('settings.lessonBatch')}
      <input
        class="number"
        type="number"
        min="1"
        max="15"
        value={settings.lessonBatchSize}
        on:change={(e) => update({ lessonBatchSize: Number(e.currentTarget.value) })}
      />
    </label>
  </section>

  <section class="card">
    <h3>{$t('settings.review')}</h3>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.groupMeaningReading}
        on:change={(e) => toggle('groupMeaningReading', e)}
      />
      {$t('settings.groupMeaningReading')}
    </label>
    <label class="setting">
      <input type="checkbox" checked={settings.meaningFirst} on:change={(e) => toggle('meaningFirst', e)} />
      {$t('settings.meaningFirst')}
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.reviewItemsLimitEnabled}
        on:change={(e) => toggle('reviewItemsLimitEnabled', e)}
      />
      {$t('settings.limitEnabled')}
    </label>
    <label class="setting">
      {$t('settings.limit')}
      <input
        class="number"
        type="number"
        min="1"
        max="100"
        value={settings.reviewItemsLimit}
        on:change={(e) => update({ reviewItemsLimit: Number(e.currentTarget.value) })}
      />
    </label>
    <label class="setting">
      {$t('settings.reviewBatch')}
      <input
        class="number"
        type="number"
        min="1"
        max="10"
        value={settings.reviewBatchSize}
        on:change={(e) => update({ reviewBatchSize: Number(e.currentTarget.value) })}
      />
    </label>
    <label class="setting">
      {$t('settings.reviewOrder')}
      <select value={settings.reviewOrder} on:change={setReviewOrder}>
        <option value="level">{$t('settings.orderLevel')}</option>
        <option value="random">{$t('settings.orderRandom')}</option>
      </select>
    </label>
    <label class="setting">
      {$t('settings.wrapUpExtra')}
      <input
        class="number"
        type="number"
        min="0"
        max="50"
        value={settings.wrapUpExtraItems}
        on:change={(e) => update({ wrapUpExtraItems: Number(e.currentTarget.value) })}
      />
    </label>
    <label class="setting">
      <input type="checkbox" checked={settings.exactMatch} on:change={(e) => toggle('exactMatch', e)} />
      {$t('settings.exactMatch')}
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.showReviewAccuracy}
        on:change={(e) => toggle('showReviewAccuracy', e)}
      />
      {$t('settings.showAccuracy')}
    </label>
  </section>

  <section class="card">
    <h3>{$t('settings.mazii')}</h3>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.maziiIntegration}
        on:change={(e) => toggle('maziiIntegration', e)}
      />
      {$t('settings.maziiIntegration')}
    </label>
  </section>

  <section class="card">
    <h3>{$t('settings.display')}</h3>
    <label class="setting">
      {$t('settings.fontSize')}
      <input
        class="number"
        type="number"
        step="0.1"
        min="0.8"
        max="2"
        value={settings.fontSize}
        on:change={(e) => update({ fontSize: Number(e.currentTarget.value) })}
      />
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.playAudioAutomatically}
        on:change={(e) => toggle('playAudioAutomatically', e)}
      />
      {$t('settings.autoplay')}
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.blurContextSentences}
        on:change={(e) => toggle('blurContextSentences', e)}
      />
      {$t('settings.blur')}
    </label>
  </section>

  <p class="muted">{$t('settings.ankiNote')}</p>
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
    margin: 0 0 0.5rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  section.card + section.card {
    margin-top: 0.85rem;
  }

  .setting {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.55rem;
    padding: 0.3rem 0;
    font-size: 0.92rem;
  }

  .setting .number {
    flex: 0 0 auto;
    width: 4.5rem;
    padding: 0.35rem 0.5rem;
    text-align: center;
  }

  select {
    font: inherit;
    background: #12141a;
    color: var(--text);
    border: 1px solid #343a46;
    border-radius: 8px;
    padding: 0.3rem 0.5rem;
  }
</style>
