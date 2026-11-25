import './app.css'

import { api } from './api'
import App from './App.svelte'

const target = document.getElementById('app')
if (target === null) {
  throw new Error('#app not found')
}
const root: HTMLElement = target

async function start(): Promise<void> {
  let state = { demo: false, loggedIn: false }
  try {
    state = await api.state()
  } catch {
    // Sidecar not up yet: render the login screen and let the user retry.
  }
  new App({ target: root, props: state })
}

void start()
