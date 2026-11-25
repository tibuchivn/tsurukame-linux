<script lang="ts">
  import { onMount } from 'svelte'

  import { api, type AppSettings } from './api'

  export let onBack: () => void

  let settings: AppSettings | null = null
  let error = ''
  let saved = ''

  onMount(async () => {
    try {
      settings = await api.settings()
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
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
      saved = 'Đã lưu'
      setTimeout(() => (saved = ''), 1200)
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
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
</script>

<header>
  <div>
    <h1>Cài đặt</h1>
    <p class="muted">Lưu ở $XDG_CONFIG_HOME/tsurukame/settings.json {saved ? `· ${saved}` : ''}</p>
  </div>
  <button class="secondary" on:click={onBack}>Quay lại</button>
</header>

{#if error}
  <p class="error">{error}</p>
{/if}

{#if settings}
  <section class="card">
    <h3>Bài học</h3>
    <label class="setting">
      <input type="checkbox" checked={settings.showKanaOnlyVocab} on:change={(e) => toggle('showKanaOnlyVocab', e)} />
      Hiện kana-only vocabulary trong reviews/lessons
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.prioritizeCurrentLevel}
        on:change={(e) => toggle('prioritizeCurrentLevel', e)}
      />
      Ưu tiên level hiện tại khi xếp lesson
    </label>
    <label class="setting">
      Số lesson mỗi phiên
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
    <h3>Review</h3>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.groupMeaningReading}
        on:change={(e) => toggle('groupMeaningReading', e)}
      />
      Hỏi nghĩa rồi reading liền nhau cho cùng một từ
    </label>
    <label class="setting">
      <input type="checkbox" checked={settings.meaningFirst} on:change={(e) => toggle('meaningFirst', e)} />
      Luôn hỏi nghĩa trước reading
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.reviewItemsLimitEnabled}
        on:change={(e) => toggle('reviewItemsLimitEnabled', e)}
      />
      Giới hạn số item mỗi phiên
    </label>
    <label class="setting">
      Giới hạn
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
      Số item mỗi lượt (batch)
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
      Thứ tự lấy item
      <select value={settings.reviewOrder} on:change={setReviewOrder}>
        <option value="level">theo level (dễ trước)</option>
        <option value="random">ngẫu nhiên</option>
      </select>
    </label>
    <label class="setting">
      <input type="checkbox" checked={settings.exactMatch} on:change={(e) => toggle('exactMatch', e)} />
      Chấm chính xác tuyệt đối (không nhận "gần đúng")
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.showReviewAccuracy}
        on:change={(e) => toggle('showReviewAccuracy', e)}
      />
      Hiện độ chính xác ở màn tổng kết
    </label>
  </section>

  <section class="card">
    <h3>Hiển thị & âm thanh</h3>
    <label class="setting">
      Cỡ chữ tiếng Nhật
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
      Tự phát audio ở màn dạy
    </label>
    <label class="setting">
      <input
        type="checkbox"
        checked={settings.blurContextSentences}
        on:change={(e) => toggle('blurContextSentences', e)}
      />
      Làm mờ câu ví dụ (bấm để hiện)
    </label>
  </section>

  <p class="muted">Anki mode không được port (không cần cho bản Linux).</p>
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
