// The UI talks to the Node sidecar. Under Vite dev / standalone serving that is
// same-origin (empty base); inside the Tauri webview the page is tauri://localhost,
// so the sidecar's loopback URL is used explicitly.
const isHttp = typeof location !== 'undefined' && /^https?:$/.test(location.protocol)

export const apiBase = isHttp ? '' : 'http://127.0.0.1:8787'

export interface QueueEntry {
  assignmentId: number
  subjectId: number
  type: string
  japanese: string
  primaryMeaning: string
  primaryReading?: string
  srsStage: number
  stageName: string
  level: number
  imageUrl?: string
}

export interface DashboardData {
  username: string
  level: number
  reviewsAvailable: number
  lessonsAvailable: number
  burnedCount: number
  stageCounts: Array<{ stage: number; name: string; count: number }>
  dueSubjects: QueueEntry[]
}

export interface AppState {
  demo: boolean
  loggedIn: boolean
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  })
  const text = await response.text()
  const body = text === '' ? {} : (JSON.parse(text) as unknown)
  if (!response.ok) {
    throw new Error((body as { error?: string }).error ?? `HTTP ${response.status}`)
  }
  return body as T
}

export const api = {
  state: () => request<AppState>('/api/state'),
  login: (token: string) =>
    request<{ ok: boolean }>('/api/login', { method: 'POST', body: JSON.stringify({ token }) }),
  logout: () => request<{ ok: boolean }>('/api/logout', { method: 'POST' }),
  sync: () => request<{ subjects: number; assignments: number; updatedAt: string }>('/api/sync', {
    method: 'POST',
  }),
  dashboard: () => request<DashboardData>('/api/dashboard'),
  queue: (kind: 'reviews' | 'lessons') =>
    request<{ kind: string; items: QueueEntry[] }>(`/api/queue?kind=${kind}`),
}
