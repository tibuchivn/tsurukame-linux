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
  recentMistakes: RecentMistake[]
  forecast?: ForecastEntry[]
}

/** One dashboard forecast row: `count` reviews appear at `at`, `total` due by then. */
export interface ForecastEntry {
  at: number
  count: number
  total: number
}

/** A wrong answer shown on the dashboard. */
export interface RecentMistake {
  subjectId: number
  type: string
  japanese: string
  primaryMeaning: string
  primaryReading?: string
  task: 'meaning' | 'reading'
  answer: string
  at: number
  level: number
  srsStage: number
}

export interface SyncProgress {
  active: boolean
  phase: string
  done: number
  total: number
}

export interface AppState {
  demo: boolean
  loggedIn: boolean
  offline?: boolean
  syncing?: SyncProgress
}

export interface AppSettings {
  showKanaOnlyVocab: boolean
  prioritizeCurrentLevel: boolean
  lessonOrder: string[]
  groupMeaningReading: boolean
  reviewBatchSize: number
  meaningFirst: boolean
  lessonBatchSize: number
  reviewItemsLimitEnabled: boolean
  reviewItemsLimit: number
  exactMatch: boolean
  showReviewAccuracy: boolean
  playAudioAutomatically: boolean
  blurContextSentences: boolean
  fontSize: number
  reviewOrder: 'random' | 'level'
  wrapUpExtraItems: number
  maziiIntegration: boolean
  uiLocale: 'vi' | 'en'
}

export interface BrowseEntry {
  subjectId: number
  type: string
  japanese: string
  level: number
  primaryMeaning: string
  primaryReading?: string
  stageName?: string
  srsStage?: number
  isBurned: boolean
}

export interface ForecastBucket {
  start: number
  end: number
  count: number
}

export interface StageCount {
  stage: number
  name: string
  category: string
  count: number
}

export interface LevelForecast {
  level: number
  totalKanji: number
  passedKanji: number
  requiredKanji: number
  remainingKanji: number
  progress: number
  projectedAt?: number
  readyToLevelUp: boolean
}

export interface Stats {
  level: number
  stageCounts: StageCount[]
  categoryCounts: Record<string, number>
  reviewsAvailable: number
  lessonsAvailable: number
  burnedCount: number
  hourly: ForecastBucket[]
  daily: ForecastBucket[]
  levelForecast: LevelForecast
  generatedAt: number
}

/**
 * Message for a caught value. Components should not repeat the
 * `caught instanceof Error ? caught.message : String(caught)` dance.
 */
export function errorMessage(caught: unknown): string {
  if (caught instanceof Error) {
    return caught.message
  }
  if (typeof caught === 'string') {
    return caught
  }
  if (caught !== null && typeof caught === 'object' && 'message' in caught) {
    return String((caught as { message: unknown }).message)
  }
  return String(caught)
}

export interface HanViet {
  word: string
  han: string | null
  reading: string | null
  /** Vietnamese senses from the same dictionary ("sự phá hoại; sự phá hủy"). */
  mean: string | null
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

export interface LessonDetail {
  subjectId: number
  type: 'radical' | 'kanji' | 'vocabulary'
  japanese: string
  level: number
  meanings: string[]
  blacklistMeanings: string[]
  primaryReadings: string[]
  alternateReadings: string[]
  meaningMnemonic?: string
  readingMnemonic?: string
  meaningHint?: string
  readingHint?: string
  partsOfSpeech: string[]
  audioUrls: string[]
  characterImageUrl?: string
}

export interface AnswerResult {
  result:
    | 'precise'
    | 'imprecise'
    | 'other_kanji_reading'
    | 'mismatching_okurigana'
    | 'contains_invalid_characters'
    | 'is_reading_but_want_meaning'
    | 'incorrect'
  ranges: Array<{ location: number; length: number }>
}

export interface ReviewQuestion {
  assignmentId: number
  subjectId: number
  taskType: 'meaning' | 'reading'
  japanese: string
  type: 'radical' | 'kanji' | 'vocabulary'
  level: number
  srsStage?: number
  stageName?: string
  reading?: string
  wrongSoFar: number
}

export interface ReviewState {
  total: number
  completed: number
  remaining: number
  finished: boolean
  wrappingUp: boolean
  wrapUpLeft?: number
  canOverride?: boolean
  answered?: number
  correct?: number
  accuracy?: number
  question: ReviewQuestion | null
}

export interface MissedItem {
  assignmentId: number
  subjectId: number
  japanese: string
  type: string
  primaryMeaning: string
  primaryReading?: string
  task: 'meaning' | 'reading'
  count: number
  srsStage: number
  stageName: string
}

export interface ReviewSummary {
  total: number
  reviewed: number
  remaining: number
  tasksAnswered: number
  tasksCorrect: number
  accuracy: number
  wrongCounts: Array<{ assignmentId: number; task: 'meaning' | 'reading'; count: number }>
  /** The same misses, with the word/type/stage filled in by the session. */
  missed?: MissedItem[]
}

export interface SubjectDetail {
  subjectId: number
  type: 'radical' | 'kanji' | 'vocabulary'
  japanese: string
  slug: string
  level: number
  meanings: string[]
  blacklistMeanings: string[]
  primaryReadings: string[]
  alternateReadings: string[]
  meaningMnemonic: FormattedSegment[]
  readingMnemonic: FormattedSegment[]
  meaningHint?: string
  readingHint?: string
  partsOfSpeech: string[]
  contextSentences: Array<{ en: string; ja: string }>
  audio: Array<{ url: string; voiceActorId?: number; gender?: string }>
  characterImageUrl?: string
  components: Array<{ subjectId: number; japanese: string; meaning: string }>
  amalgamations: Array<{ subjectId: number; japanese: string; meaning: string }>
  assignment?: {
    srsStage: number
    stageName: string
    availableAt?: number
    startedAt?: number
    passedAt?: number
    burnedAt?: number
    isLessonStage: boolean
    isBurned: boolean
  }
  studyMaterials?: {
    meaningNote?: string
    readingNote?: string
    meaningSynonyms: string[]
    hidden: boolean
  }
}

export interface FormattedSegment {
  text: string
  formats: string[]
  linkUrl?: string
}

export const api = {
  state: () => request<AppState>('/api/state'),
  hanViet: (word: string, remote = false) =>
    request<HanViet>(
      `/api/hanviet?word=${encodeURIComponent(word)}${remote ? '&remote=1' : ''}`,
    ),
  login: (token: string) =>
    request<{ ok: boolean }>('/api/login', { method: 'POST', body: JSON.stringify({ token }) }),
  logout: () => request<{ ok: boolean }>('/api/logout', { method: 'POST' }),
  sync: () => request<{ subjects: number; assignments: number; updatedAt: string }>('/api/sync', {
    method: 'POST',
  }),
  dashboard: () => request<DashboardData>('/api/dashboard'),
  queue: (kind: 'reviews' | 'lessons') =>
    request<{ kind: string; items: QueueEntry[] }>(`/api/queue?kind=${kind}`),
  lesson: (subjectId: number) => request<LessonDetail>(`/api/lesson?subjectId=${subjectId}`),
  answer: (subjectId: number, taskType: 'meaning' | 'reading', answer: string) =>
    request<AnswerResult>('/api/answer', {
      method: 'POST',
      body: JSON.stringify({ subjectId, taskType, answer }),
    }),
  startLesson: (assignmentId: number) =>
    request<{ startedAt: number }>('/api/lesson/start', {
      method: 'POST',
      body: JSON.stringify({ assignmentId }),
    }),
  reviewStart: () => request<ReviewState>('/api/review/start', { method: 'POST' }),
  reviewState: () => request<ReviewState>('/api/review/state'),
  reviewAnswer: (answer: string) =>
    request<{ state: ReviewState; result: AnswerResult; accepted: boolean; sendError?: string }>(
      '/api/review/answer',
      { method: 'POST', body: JSON.stringify({ answer }) },
    ),
  reviewUndo: () => request<ReviewState>('/api/review/undo', { method: 'POST' }),
  reviewOverride: () =>
    request<{ state: ReviewState; overridden: boolean }>('/api/review/override', { method: 'POST' }),
  reviewWrapUp: () => request<ReviewState>('/api/review/wrapup', { method: 'POST' }),
  reviewSummary: () => request<ReviewSummary>('/api/review/summary'),
  reviewEnd: () => request<{ ok: boolean }>('/api/review/end', { method: 'POST' }),
  subject: (subjectId: number) => request<SubjectDetail>(`/api/subject?subjectId=${subjectId}`),
  settings: () => request<AppSettings>('/api/settings'),
  saveSettings: (settings: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', {
      method: 'POST',
      body: JSON.stringify({ settings }),
    }),
  stats: () => request<Stats>('/api/stats'),
  browse: (query: string, level?: number) =>
    request<{ items: BrowseEntry[] }>(
      `/api/browse?q=${encodeURIComponent(query)}${level === undefined ? '' : `&level=${level}`}`,
    ),
  saveStudyMaterials: (body: {
    subjectId: number
    meaningNote?: string
    meaningSynonyms?: string[]
  }) =>
    request<{ meaningNote?: string; meaningSynonyms: string[] }>('/api/study-materials', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
}
