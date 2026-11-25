import './app.css'

import { api } from './api'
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
}

async function start(): Promise<void> {
  let state: BootState = { demo: false, loggedIn: false, offline: false }
  try {
    const loaded = await api.state()
    state = { demo: loaded.demo, loggedIn: loaded.loggedIn, offline: loaded.offline ?? false }
  } catch {
    // Sidecar not up yet: render the login screen and let the user retry.
  }

  try {
    const settings = await api.settings()
    document.documentElement.style.setProperty('--jp-scale', String(settings.fontSize))
    setLocale(settings.uiLocale)
  } catch {
    // Settings are optional for boot.
  }

  new App({ target: root, props: state })
}

void start()
