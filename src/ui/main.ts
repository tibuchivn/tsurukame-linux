import './app.css'

import App from './App.svelte'

const target = document.getElementById('app')
if (target === null) {
  throw new Error('#app not found')
}

interface State {
  demo: boolean
  loggedIn: boolean
}

async function initialState(): Promise<State> {
  try {
    const response = await fetch('/api/state')
    if (!response.ok) {
      return { demo: false, loggedIn: false }
    }
    return (await response.json()) as State
  } catch {
    return { demo: false, loggedIn: false }
  }
}

void initialState().then((state) => {
  new App({ target, props: state })
})
