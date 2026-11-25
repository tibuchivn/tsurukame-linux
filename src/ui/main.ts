import './app.css'

import { api, type SyncProgress } from './api'
import { setLocale } from './i18n'
import App from './App.svelte'

const target = document.getElementById('app')
if (target === null) {
  throw new Error('#app not found')
}
const root: HTMLElement = target

interface BootState {
  demo: boolean
  loggedIn: boolean
  offline: boolean
  syncing?: SyncProgress
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * The webview can be painted before the sidecar is listening (the shell spawns it at
 * startup), so both the state and the settings fetch are retried. Without this the UI
 * falls back to the default locale and the saved language looks "reset" after login.
 */
async function stateWithRetry(): Promise<BootState | undefined> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const loaded = await api.state()
      return {
        demo: loaded.demo,
        loggedIn: loaded.loggedIn,
        offline: loaded.offline ?? false,
        syncing: loaded.syncing,
      }
    } catch {
      await sleep(250)
    }
  }
  return undefined
}

async function applySettingsOnce(): Promise<void> {
  try {
    const settings = await api.settings()
    document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
    setLocale(settings.uiLocale)
  } catch {
    // Settings are optional for boot; the screens fetch them again when they mount.
  }
}

async function start(): Promise<void> {
  const loaded = await stateWithRetry()
  const state: BootState = loaded ?? {
    demo: false,
    loggedIn: false,
    offline: false,
    syncing: undefined,
  }

  await applySettingsOnce()

  new App({ target: root, props: state })
}

void start()
