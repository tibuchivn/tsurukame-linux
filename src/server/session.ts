// App session: holds the token, the cached catalogue and the derived queues.
// This is the seam the UI talks to; a Tauri/Electron shell only has to host it.
import { WaniKaniClient } from '../api/client.js'
import type { Assignment, ParsedSubject, StudyMaterial, User } from '../api/parse.js'
import type { Progress } from '../api/progress.js'
import type { AnswerResult, TaskType } from '../srs/types.js'
import type { ReviewQuestion, ReviewState } from './reviewFlow.js'
import { checkAnswer, normalizedString } from '../srs/answerChecker.js'
import { convertKanaText } from '../srs/kanaInput.js'
import { parseFormattedText, type FormattedSegment } from '../srs/markup.js'
import type { EngineItem, ReviewSummary } from '../srs/reviewEngine.js'
import { CatalogStore, EMPTY_MARKERS, type SyncMarkers } from '../db/catalog.js'
import { enqueueProgress, flushPendingProgress } from '../db/pendingProgress.js'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSettings,
  saveSettings,
  settingsPath,
  type AppSettings,
} from '../settings.js'
import type { QueueAssignment, QueueSettings } from '../srs/reviewItem.js'
import {
  DEFAULT_QUEUE_SETTINGS,
  readyForBurnedReview,
  readyForLessons,
  readyForReview,
  sortForLessons,
  upcomingReviews,
} from '../srs/reviewItem.js'
import { SrsStage, stageName } from '../srs/srsStage.js'
import { DEMO_ASSIGNMENTS, DEMO_SUBJECTS, DEMO_USER } from './demoData.js'
import { buildStats, type Stats } from './stats.js'
import { ReviewFlow } from './reviewFlow.js'
import { logError, logInfo, logWarn } from '../log.js'
import {
  ensureHanViet,
  lookupHanViet,
  lookupHanVietKanji,
  lookupRemoteHanViet,
  MAZII_MISS_TTL_SECONDS,
  saveRemoteHanViet,
} from './hanViet.js'
import { fetchMaziiHanViet, hasKanji, maziiDisabled } from './mazii.js'
import { clearToken, loadToken, saveToken, tokenFingerprint } from './tokenStore.js'
import { parseAssignment, parseSubject, parseUser, subjectTypeOf } from '../api/parse.js'

export interface QueueEntry {
  assignmentId: number
  subjectId: number
  type: 'radical' | 'kanji' | 'vocabulary'
  japanese: string
  primaryMeaning: string
  primaryReading?: string
  srsStage: number
  stageName: string
  level: number
  imageUrl?: string
}

export interface Dashboard {
  username: string
  level: number
  reviewsAvailable: number
  lessonsAvailable: number
  burnedCount: number
  stageCounts: Array<{ stage: number; name: string; count: number }>
  recentMistakes: RecentMistake[]
  /** Upcoming reviews per local hour (next few), with the running total. */
  forecast: ForecastEntry[]
}

/** One forecast row: `count` reviews appear at `at`, `total` are due by then. */
export interface ForecastEntry {
  /** Start of the local hour, epoch seconds. */
  at: number
  count: number
  total: number
}

/** Start of the local hour an epoch-second timestamp falls in. */
function hourStart(atSeconds: number): number {
  const date = new Date(atSeconds * 1000)
  date.setMinutes(0, 0, 0)
  return Math.trunc(date.getTime() / 1000)
}

/**
 * Groups the upcoming reviews by local hour, oldest first, and keeps at most `limit`
 * hours. `base` is how many reviews are already waiting, so `total` is what the queue
 * would hold at that hour if nothing were reviewed in between.
 */
export function buildForecast(
  upcoming: Array<{ availableAt?: number }>,
  base: number,
  limit = 10,
): ForecastEntry[] {
  const counts = new Map<number, number>()
  for (const item of upcoming) {
    if (item.availableAt === undefined) {
      continue
    }
    const hour = hourStart(item.availableAt)
    counts.set(hour, (counts.get(hour) ?? 0) + 1)
  }
  let running = base
  return [...counts.entries()]
    .sort((left, right) => left[0] - right[0])
    .slice(0, limit)
    .map(([at, count]) => {
      running += count
      return { at, count, total: running }
    })
}

/** One wrong answer, newest first on the dashboard. */
export interface RecentMistake {
  subjectId: number
  type: 'radical' | 'kanji' | 'vocabulary'
  japanese: string
  primaryMeaning: string
  primaryReading?: string
  task: 'meaning' | 'reading'
  /** What the user typed. */
  answer: string
  /** Epoch milliseconds. */
  at: number
  level: number
  srsStage: number
}

export type { ReviewQuestion, ReviewState } from './reviewFlow.js'

/** A missed task in the end-of-session summary, labelled for the UI. */
export interface MissedItem {
  assignmentId: number
  subjectId: number
  japanese: string
  type: 'radical' | 'kanji' | 'vocabulary'
  primaryMeaning: string
  primaryReading?: string
  task: 'meaning' | 'reading'
  count: number
  /** SRS stage the item was at during this review (WaniKani will demote it on submit). */
  srsStage: number
  stageName: string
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

export interface BrowseEntry {
  subjectId: number
  type: 'radical' | 'kanji' | 'vocabulary'
  japanese: string
  level: number
  primaryMeaning: string
  primaryReading?: string
  stageName?: string
  /** Raw SRS stage so the UI can localise the label. */
  srsStage?: number
  isBurned: boolean
}

/** Phases of the sync shown to the user while it runs. */
export type SyncPhase = 'idle' | 'subjects' | 'subjects-save' | 'assignments' | 'study-materials'

export interface SyncProgress {
  active: boolean
  phase: SyncPhase
  done: number
  total: number
}

/** What a completed sync reports back (used by login logging and settings pull). */
export interface SyncSummary {
  subjects: number
  assignments: number
  updatedAt: string
  pendingSent: number
  offline: boolean
}

export interface SessionOptions {
  demo?: boolean
  settings?: Partial<AppSettings>
  /** SQLite file for the persistent catalogue; omit for an in-memory session. */
  dbPath?: string
  /** Settings file (defaults to $XDG_CONFIG_HOME/tsurukame/settings.json). */
  settingsPath?: string
  /** Injectable fetch, for tests. */
  fetchImpl?: typeof fetch
  /** Injectable RNG for the random review order, for tests. */
  random?: () => number
  /** Injectable fetch for the Mazii Hán Việt fallback, for tests. */
  maziiFetch?: typeof fetch
}

/** Fisher–Yates, the same as Swift's `Array.shuffle()`: in place on a copy, unbiased. */
export function shuffle<T>(list: T[], random: () => number): T[] {
  const copy = [...list]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    ;[copy[index], copy[swap]] = [copy[swap] as T, copy[index] as T]
  }
  return copy
}

/** True when the query appears in the kanji, slug, meaning or any reading. */
function matchesBrowseQuery(subject: ParsedSubject, query: string): boolean {
  const haystacks = [
    subject.japanese,
    subject.slug,
    ...(subject.meanings ?? []).map((meaning) => meaning.meaning),
    ...(subject.readings ?? []).map((reading) => reading.reading),
  ]
  return haystacks.some((haystack) => haystack.toLowerCase().includes(query))
}

export class Session {
  private client?: WaniKaniClient
  private user?: User
  private subjects = new Map<number, ParsedSubject>()
  private assignments = new Map<number, Assignment>()
  private studyMaterials = new Map<number, StudyMaterial>()
  private readonly demo: boolean
  private readonly random: () => number
  private readonly maziiFetch: typeof fetch
  private appSettings: AppSettings
  private readonly settingsFile: string
  private store?: CatalogStore
  private markers: SyncMarkers = { ...EMPTY_MARKERS }
  private cachedUser?: User
  private offline = false
  private lastSync?: string
  private readonly fetchImpl?: typeof fetch
  /** Live progress for the first, expensive sync (subjects/assignments/notes). */
  private syncState: SyncProgress = { active: false, phase: 'idle', done: 0, total: 0 }

  constructor(options: SessionOptions = {}) {
    this.demo = options.demo ?? false
    this.settingsFile = options.settingsPath ?? settingsPath()
    this.appSettings = normalizeSettings({
      ...loadSettings(this.settingsFile),
      ...(options.settings ?? {}),
    })
    this.fetchImpl = options.fetchImpl
    this.random = options.random ?? Math.random
    this.maziiFetch = options.maziiFetch ?? fetch

    if (options.dbPath !== undefined) {
      this.store = new CatalogStore(options.dbPath)
      const snapshot = this.store.load()
      this.loadSubjects(snapshot.subjects)
      for (const assignment of snapshot.assignments) {
        this.assignments.set(assignment.id, assignment)
      }
      for (const material of snapshot.studyMaterials) {
        this.studyMaterials.set(material.subjectId, material)
      }
      this.markers = snapshot.markers
      if (snapshot.user !== undefined) {
        this.cachedUser = snapshot.user as User
      }
      logInfo('cache loaded', {
        db: options.dbPath,
        subjects: snapshot.subjects.length,
        assignments: snapshot.assignments.length,
        schemaVersion: snapshot.schemaVersion,
      })
    }
    logInfo('session created', { demo: this.demo, settings: this.settingsFile })
  }

  /** Queue-facing view of the persisted settings. */
  private get settings(): QueueSettings {
    return {
      showKanaOnlyVocab: this.appSettings.showKanaOnlyVocab,
      prioritizeCurrentLevel: this.appSettings.prioritizeCurrentLevel,
      lessonOrder: this.appSettings.lessonOrder,
    }
  }

  /** `{active, phase, done, total}` while a sync is running; polled by the UI. */
  syncProgress(): SyncProgress {
    return { ...this.syncState }
  }

  isOffline(): boolean {
    return this.offline
  }

  isDemo(): boolean {
    return this.demo
  }

  currentSettings(): AppSettings {
    return { ...this.appSettings }
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    this.appSettings = saveSettings({ ...this.appSettings, ...partial }, this.settingsFile)
    return this.currentSettings()
  }

  get isLoggedIn(): boolean {
    return this.user !== undefined
  }

  async login(token: string): Promise<void> {
    if (this.demo) {
      this.user = parseUser(DEMO_USER)
      this.loadSubjects(DEMO_SUBJECTS.map(parseSubject))
      for (const resource of DEMO_ASSIGNMENTS) {
        const assignment = parseAssignment(resource)
        if (assignment !== undefined) {
          this.assignments.set(assignment.id, assignment)
        }
      }
      this.lastSync = new Date().toISOString()
      // A couple of wrong answers so the dashboard's recent-mistakes card has content.
      this.recordMistake(440, 'meaning', 'moon')
      this.recordMistake(2460, 'reading', 'さん')
      return
    }

    const client = new WaniKaniClient({ token, fetchImpl: this.fetchImpl })
    this.client = client
    const loginStart = Date.now()
    logInfo('login started')

    try {
      this.user = await client.user()
      this.cachedUser = this.user
      this.store?.saveUser(this.user)
      this.offline = false
      const storage = saveToken(token)
      logInfo('login: user fetched', {
        username: this.user.username,
        level: this.user.level,
        ms: Date.now() - loginStart,
        // Never the token itself — only where it was written and a fingerprint.
        tokenStorage: storage ?? 'not stored',
        tokenFingerprint: tokenFingerprint(token),
      })
    } catch (error) {
      // A rejected token is not an offline start: caching the account must not hide a
      // revoked/typo'd token, or the app silently "restores" a session that cannot sync.
      const status = (error as { status?: number }).status
      if (status === 401 || status === 403) {
        this.client = undefined
        // Only forget the token that was actually stored: a typo or an old token pasted in
        // the login box must not wipe the working token the keyring still holds.
        const stored = this.demo ? undefined : loadToken()
        if (stored !== undefined && stored.token === token.trim()) {
          clearToken()
        }
        logWarn('login: token rejected', { status })
        throw error
      }

      // Offline start: fall back to the cached account instead of forcing a login.
      if (this.cachedUser === undefined) {
        this.client = undefined
        throw error
      }
      this.user = this.cachedUser
      this.offline = true
      logWarn('login: using cached account (offline)', {
        error: error instanceof Error ? error.message : String(error),
      })
    }

    try {
      const summary = await this.sync()
      logInfo('login finished', { ...summary, ms: Date.now() - loginStart })
    } catch (error) {
      this.offline = true
      logError('login: sync failed', {
        error: error instanceof Error ? error.message : String(error),
        ms: Date.now() - loginStart,
      })
    }
  }

  /**
   * Logs in with the remembered token, if any. Called once at startup so opening the app
   * does not require pasting the token again. A rejected (401) token is forgotten.
   */
  async restore(): Promise<boolean> {
    if (this.demo) {
      return false
    }
    const stored = loadToken()
    if (stored === undefined) {
      return false
    }

    try {
      await this.login(stored.token)
      logInfo('session restored from stored token', { storage: stored.storage })
      return this.isLoggedIn
    } catch (error) {
      const status = (error as { status?: number }).status
      logWarn('stored token was rejected', {
        storage: stored.storage,
        status: status ?? null,
        tokenFingerprint: tokenFingerprint(stored.token),
        error: error instanceof Error ? error.message : String(error),
      })
      if (status === 401) {
        clearToken()
      }
      return false
    }
  }

  logout(): void {
    if (!this.demo) {
      clearToken()
    }
    this.client = undefined
    this.user = undefined
    this.cachedUser = undefined
    this.offline = false
    this.subjects.clear()
    this.assignments.clear()
    this.studyMaterials.clear()
    this.markers = { ...EMPTY_MARKERS }
    this.store?.clearAll()
  }

  private loadSubjects(subjects: ParsedSubject[]): void {
    this.subjects.clear()
    for (const subject of subjects) {
      this.subjects.set(subject.id, subject)
    }
  }

  /**
   * Flushes queued offline writes, then pulls changes since the last sync markers.
   * Always clears the progress flag, even when the network dies mid-sync.
   */
  async sync(): Promise<SyncSummary> {
    try {
      return await this.runSync()
    } finally {
      this.syncState = { active: false, phase: 'idle', done: 0, total: 0 }
    }
  }

  private async runSync(): Promise<SyncSummary> {
    if (this.client === undefined) {
      throw new Error('not logged in')
    }
    const client = this.client

    let pendingSent = 0
    if (this.store !== undefined) {
      const flushed = await flushPendingProgress(this.store.db, (progress) =>
        client.sendProgress(progress),
      )
      pendingSent = flushed.sent
    }

    this.syncState = { active: true, phase: 'subjects', done: 0, total: 0 }
    const phaseStart = Date.now()
    const subjectResult = await client.subjects(this.markers.subjectsUpdatedAfter, (fetched, total) => {
      this.syncState = { active: true, phase: 'subjects', done: fetched, total }
    })
    this.syncState = {
      active: true,
      phase: 'subjects-save',
      done: subjectResult.subjects.length,
      total: subjectResult.subjects.length,
    }
    for (const subject of subjectResult.subjects) {
      this.subjects.set(subject.id, subject)
    }
    this.store?.saveSubjects(subjectResult.subjects)
    this.markers.subjectsUpdatedAfter = subjectResult.updatedAt
    logInfo('sync: subjects', {
      received: subjectResult.subjects.length,
      cached: this.subjects.size,
      ms: Date.now() - phaseStart,
    })

    this.syncState = { active: true, phase: 'assignments', done: 0, total: 0 }
    const assignmentsStart = Date.now()
    const assignmentResult = await client.assignments(
      this.markers.assignmentsUpdatedAfter,
      (fetched, total) => {
        this.syncState = { active: true, phase: 'assignments', done: fetched, total }
      },
    )
    for (const assignment of assignmentResult.assignments) {
      this.assignments.set(assignment.id, assignment)
    }
    this.store?.saveAssignments(assignmentResult.assignments)
    this.markers.assignmentsUpdatedAfter = assignmentResult.updatedAt
    logInfo('sync: assignments', {
      received: assignmentResult.assignments.length,
      ms: Date.now() - assignmentsStart,
    })

    this.syncState = { active: true, phase: 'study-materials', done: 0, total: 0 }
    const studyStart = Date.now()
    const studyResult = await client.studyMaterials(
      this.markers.studyMaterialsUpdatedAfter,
      (fetched, total) => {
        this.syncState = { active: true, phase: 'study-materials', done: fetched, total }
      },
    )
    for (const material of studyResult.studyMaterials) {
      this.studyMaterials.set(material.subjectId, material)
    }
    this.store?.saveStudyMaterials(studyResult.studyMaterials)
    this.markers.studyMaterialsUpdatedAfter = studyResult.updatedAt
    logInfo('sync: study materials', {
      received: studyResult.studyMaterials.length,
      ms: Date.now() - studyStart,
    })

    this.store?.saveMarkers(this.markers)
    this.syncState = { active: false, phase: 'idle', done: 0, total: 0 }
    this.lastSync = new Date().toISOString()
    this.offline = false

    return {
      subjects: this.subjects.size,
      assignments: this.assignments.size,
      updatedAt: assignmentResult.updatedAt,
      pendingSent,
      offline: false,
    }
  }

  /** Sends progress; on failure queues it for the next sync (offline support). */
  private async sendProgress(progress: Progress): Promise<void> {
    if (this.client === undefined) {
      return
    }
    try {
      await this.client.sendProgress(progress)
      this.offline = false
      this.lastSendError = undefined
    } catch (error) {
      this.lastSendError = error instanceof Error ? error.message : String(error)
      this.offline = true
      if (this.store !== undefined) {
        enqueueProgress(this.store.db, progress)
      }
    }
  }

  /**
   * Writes a note/synonyms through PUT (or POST the first time) /study_materials.
   * Not queued offline: the user is editing text, so surfacing the error is better
   * than silently keeping an unsynced draft.
   */
  async updateStudyMaterials(
    subjectId: number,
    changes: { meaningNote?: string; meaningSynonyms?: string[] },
  ): Promise<{ meaningNote?: string; meaningSynonyms: string[] }> {
    if (this.client === undefined) {
      throw new Error('Chưa đăng nhập bằng token WaniKani thật — không lưu được ghi chú.')
    }

    const existing = this.studyMaterials.get(subjectId)
    const saved = await this.client.saveStudyMaterial({
      id: existing?.id,
      subjectId,
      meaningNote: changes.meaningNote ?? existing?.meaningNote,
      meaningSynonyms: changes.meaningSynonyms ?? existing?.meaningSynonyms ?? [],
    })

    this.studyMaterials.set(subjectId, saved)
    this.store?.saveStudyMaterials([saved])
    return { meaningNote: saved.meaningNote, meaningSynonyms: saved.meaningSynonyms }
  }

  /** Statistics screen payload: SRS distribution, forecast, level-up projection. */
  stats(now?: number): Stats {
    const at = now ?? Date.now() / 1000
    const assignments = this.queueAssignments()
    const context = this.filterContext()
    return buildStats({
      level: this.user?.level ?? 0,
      assignments,
      now: at,
      reviewsAvailable: readyForReview(assignments, context).length,
      lessonsAvailable: readyForLessons(assignments, context).length,
      utcOffsetSeconds: -new Date(at * 1000).getTimezoneOffset() * 60,
    })
  }

  /** Search / browse the cached catalogue (kanji, meanings, slug, level). */
  browse(options: { query?: string; level?: number; limit?: number } = {}): BrowseEntry[] {
    const query = (options.query ?? '').trim().toLowerCase()
    const limit = Math.min(200, Math.max(1, options.limit ?? 60))

    const assignmentBySubject = new Map<number, Assignment>()
    for (const assignment of this.assignments.values()) {
      assignmentBySubject.set(assignment.subjectId, assignment)
    }

    const results: BrowseEntry[] = []
    for (const subject of this.subjects.values()) {
      if (options.level !== undefined && subject.level !== options.level) {
        continue
      }
      const meanings = subject.meanings ?? []
      if (query !== '' && !matchesBrowseQuery(subject, query)) {
        continue
      }

      const assignment = assignmentBySubject.get(subject.id)
      results.push({
        subjectId: subject.id,
        type: subjectTypeOf(subject),
        japanese: subject.japanese,
        level: subject.level,
        primaryMeaning:
          meanings.find((meaning) => meaning.type === 'primary')?.meaning ??
          meanings[0]?.meaning ??
          '',
        primaryReading: subject.primaryReadings?.[0],
        stageName:
          assignment?.srsStageNumber === undefined
            ? undefined
            : stageName(assignment.srsStageNumber as SrsStage),
        srsStage: assignment?.srsStageNumber,
        isBurned: assignment?.srsStageNumber === SrsStage.burned,
      })
    }

    return results
      .sort((left, right) => left.level - right.level || left.subjectId - right.subjectId)
      .slice(0, limit)
  }

  /** Assignment + cached subject, flattened for the SRS queue rules. */
  private queueAssignments(): QueueAssignment[] {
    const queueAssignments: QueueAssignment[] = []
    for (const assignment of this.assignments.values()) {
      const subject = this.subjects.get(assignment.subjectId)
      if (subject === undefined) {
        continue
      }
      queueAssignments.push({
        id: assignment.id,
        subjectId: assignment.subjectId,
        subjectType: subjectTypeOf(subject),
        srsStageNumber: assignment.srsStageNumber,
        availableAt: assignment.availableAt,
        startedAt: assignment.startedAt,
        passedAt: assignment.passedAt,
        burnedAt: assignment.burnedAt,
        isKanaOnlyVocab: assignment.isKanaOnlyVocab,
        level: subject.level,
      })
    }
    return queueAssignments
  }

  private filterContext() {
    return {
      settings: this.settings,
      hasUser: this.isLoggedIn,
      isValidSubject: (subjectId: number) => this.subjects.has(subjectId),
      now: () => Date.now() / 1000,
    }
  }

  private toEntry(assignment: QueueAssignment): QueueEntry {
    const subject = this.subjects.get(assignment.subjectId)!
    const meanings = subject.meanings ?? []
    const primaryMeaning =
      meanings.find((meaning) => meaning.type === 'primary')?.meaning ?? meanings[0]?.meaning ?? ''
    return {
      assignmentId: assignment.id,
      subjectId: assignment.subjectId,
      type: assignment.subjectType,
      japanese: subject.japanese === '' ? subject.slug.toUpperCase() : subject.japanese,
      primaryMeaning,
      primaryReading: subject.primaryReadings?.[0],
      srsStage: assignment.srsStageNumber ?? SrsStage.unlocking,
      stageName: stageName((assignment.srsStageNumber ?? SrsStage.unlocking) as SrsStage),
      level: assignment.level,
      imageUrl: subject.characterImageUrl,
    }
  }

  dashboard(): Dashboard {
    if (this.user === undefined) {
      throw new Error('not logged in')
    }

    const context = this.filterContext()
    const assignments = this.queueAssignments()
    const reviews = readyForReview(assignments, context)
    const lessons = readyForLessons(assignments, context)

    const counts = new Map<number, number>()
    for (const assignment of assignments) {
      const stage = assignment.srsStageNumber
      if (stage === undefined) {
        continue
      }
      counts.set(stage, (counts.get(stage) ?? 0) + 1)
    }
    const stageCounts = [...counts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([stage, count]) => ({ stage, name: stageName(stage as SrsStage), count }))

    return {
      username: this.user.username,
      level: this.user.level,
      reviewsAvailable: reviews.length,
      lessonsAvailable: lessons.length,
      burnedCount: readyForBurnedReview(assignments, context).length,
      stageCounts,
      recentMistakes: this.recentMistakes(6),
      forecast: buildForecast(
        upcomingReviews(assignments, context).map((item) => item.assignment),
        reviews.length,
        10,
      ),
    }
  }

  /** Saves a wrong answer so the dashboard can list the latest ones. */
  private recordMistake(subjectId: number, task: 'meaning' | 'reading', answer: string): void {
    const db = this.store?.db
    if (db === undefined) {
      return
    }
    try {
      db.prepare('INSERT INTO review_mistakes (subject_id, task, answer, at) VALUES (?, ?, ?, ?)').run(
        subjectId,
        task,
        answer,
        Date.now(),
      )
    } catch (error) {
      logWarn('could not record a mistake', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Latest wrong answers, one row per subject+task (the newest of each). */
  private recentMistakes(limit: number): RecentMistake[] {
    const db = this.store?.db
    if (db === undefined) {
      return []
    }
    const rows = db
      .prepare(
        'SELECT subject_id, task, answer, at FROM review_mistakes ORDER BY at DESC, id DESC LIMIT 200',
      )
      .all() as Array<{ subject_id?: number; task?: string; answer?: string; at?: number }>

    const seen = new Set<string>()
    const assignBySubject = new Map(
      [...this.assignments.values()].map((assignment) => [assignment.subjectId, assignment]),
    )
    const mistakes: RecentMistake[] = []
    for (const row of rows) {
      const subjectId = row.subject_id
      const task = row.task
      if (subjectId === undefined || (task !== 'meaning' && task !== 'reading')) {
        continue
      }
      const key = `${subjectId}:${task}`
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      const subject = this.subjects.get(subjectId)
      const assignment = assignBySubject.get(subjectId)
      if (subject === undefined) {
        continue
      }
      mistakes.push({
        subjectId,
        type: subjectTypeOf(subject),
        japanese: subject.japanese,
        primaryMeaning: subject.meanings?.[0]?.meaning ?? '',
        primaryReading: subject.readings?.[0]?.reading,
        task,
        answer: row.answer ?? '',
        at: row.at ?? 0,
        level: subject.level,
        srsStage: assignment?.srsStageNumber ?? 0,
      })
      if (mistakes.length >= limit) {
        break
      }
    }
    return mistakes
  }

  queue(kind: 'reviews' | 'lessons'): QueueEntry[] {
    const context = this.filterContext()
    const assignments = this.queueAssignments()
    if (kind === 'lessons') {
      return sortForLessons(readyForLessons(assignments, context), this.settings).map((item) =>
        this.toEntry(item.assignment),
      )
    }
    return readyForReview(assignments, context).map((item) => this.toEntry(item.assignment))
  }

  /** Everything the lesson screen shows for one subject. */
  lessonDetail(subjectId: number): {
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
  } {
    const subject = this.subjects.get(subjectId)
    if (subject === undefined) {
      throw new Error(`unknown subject ${subjectId}`)
    }

    const meanings = subject.meanings ?? []
    return {
      subjectId,
      type: subjectTypeOf(subject),
      japanese: subject.japanese,
      level: subject.level,
      meanings: meanings.filter((meaning) => meaning.type !== 'blacklist').map((meaning) => meaning.meaning),
      blacklistMeanings: meanings
        .filter((meaning) => meaning.type === 'blacklist')
        .map((meaning) => meaning.meaning),
      primaryReadings: subject.primaryReadings ?? [],
      alternateReadings: subject.alternateReadings ?? [],
      meaningMnemonic: subject.meaningMnemonic,
      readingMnemonic: subject.readingMnemonic,
      meaningHint: subject.meaningHint,
      readingHint: subject.readingHint,
      partsOfSpeech: subject.partsOfSpeech,
      audioUrls: subject.audioUrls.map((audio) => audio.url),
      characterImageUrl: subject.characterImageUrl,
    }
  }

  /** Full subject page payload: mnemonics as formatted segments, SRS state, notes. */
  subjectDetail(subjectId: number): SubjectDetail {
    const subject = this.subjects.get(subjectId)
    if (subject === undefined) {
      throw new Error(`unknown subject ${subjectId}`)
    }

    const brief = (id: number): { subjectId: number; japanese: string; meaning: string } => {
      const related = this.subjects.get(id)
      const relatedMeanings = related?.meanings ?? []
      return {
        subjectId: id,
        japanese: related?.japanese ?? '',
        meaning:
          relatedMeanings.find((meaning) => meaning.type === 'primary')?.meaning ??
          relatedMeanings[0]?.meaning ??
          '',
      }
    }

    const meanings = subject.meanings ?? []
    const assignment = [...this.assignments.values()].find((entry) => entry.subjectId === subjectId)
    const materials = this.studyMaterials.get(subjectId)
    const stage = (assignment?.srsStageNumber ?? SrsStage.unlocking) as SrsStage

    return {
      subjectId,
      type: subjectTypeOf(subject),
      japanese: subject.japanese,
      slug: subject.slug,
      level: subject.level,
      meanings: meanings
        .filter((meaning) => meaning.type !== 'blacklist')
        .map((meaning) => meaning.meaning),
      blacklistMeanings: meanings
        .filter((meaning) => meaning.type === 'blacklist')
        .map((meaning) => meaning.meaning),
      primaryReadings: subject.primaryReadings ?? [],
      alternateReadings: subject.alternateReadings ?? [],
      meaningMnemonic: parseFormattedText(subject.meaningMnemonic),
      readingMnemonic: parseFormattedText(subject.readingMnemonic),
      meaningHint: subject.meaningHint,
      readingHint: subject.readingHint,
      partsOfSpeech: subject.partsOfSpeech,
      contextSentences: subject.contextSentences,
      audio: subject.audioUrls,
      characterImageUrl: subject.characterImageUrl,
      components: (subject.componentSubjectIds ?? []).map(brief),
      amalgamations: (subject.amalgamationSubjectIds ?? []).map(brief),
      assignment:
        assignment === undefined
          ? undefined
          : {
              srsStage: assignment.srsStageNumber ?? SrsStage.unlocking,
              stageName: stageName(stage),
              availableAt: assignment.availableAt,
              startedAt: assignment.startedAt,
              passedAt: assignment.passedAt,
              burnedAt: assignment.burnedAt,
              isLessonStage:
                assignment.startedAt === undefined &&
                assignment.srsStageNumber === SrsStage.unlocking,
              isBurned: assignment.srsStageNumber === SrsStage.burned,
            },
      studyMaterials:
        materials === undefined
          ? undefined
          : {
              meaningNote: materials.meaningNote,
              readingNote: materials.readingNote,
              meaningSynonyms: materials.meaningSynonyms,
              hidden: materials.hidden,
            },
    }
  }

  /**
   * Grades one answer with the ported AnswerChecker (the UI normalizes nothing;
   * this mirrors ReviewViewController calling normalizedString first).
   */
  answer(subjectId: number, taskType: TaskType, rawAnswer: string): AnswerResult {
    const subject = this.subjects.get(subjectId)
    if (subject === undefined) {
      throw new Error(`unknown subject ${subjectId}`)
    }

    // The iOS answer field converts romaji to kana while typing (TKMKanaInput),
    // so a reading answer reaching the checker is already kana. Do the same here
    // before normalizing, otherwise "san" would never become "さん".
    const typed = taskType === 'reading' ? convertKanaText(rawAnswer).text : rawAnswer

    const source = { getSubject: (id: number) => this.subjects.get(id) }
    const result = checkAnswer(
      normalizedString(typed, taskType),
      subject,
      this.studyMaterials.get(subjectId),
      taskType,
      source,
    )

    // iOS `exactMatch`: "almost right" answers are wrong instead of accepted.
    if (this.appSettings.exactMatch && result.result === 'imprecise') {
      return { result: 'incorrect', ranges: result.ranges }
    }

    return result
  }

  /**
   * Marks a lesson as started: PUT /assignments/{id}/start on the server and, so the
   * lesson queue updates immediately, set started_at locally.
   */
  async startLesson(assignmentId: number): Promise<{ startedAt: number }> {
    const assignment = this.assignments.get(assignmentId)
    if (assignment === undefined) {
      throw new Error(`unknown assignment ${assignmentId}`)
    }

    const createdAt = Math.trunc(Date.now() / 1000)
    await this.sendProgress({
      assignmentId,
      isLesson: true,
      meaningWrongCount: 0,
      readingWrongCount: 0,
      createdAt,
    })
    this.assignments.set(assignmentId, { ...assignment, startedAt: createdAt })
    this.store?.saveAssignments([{ ...assignment, startedAt: createdAt }])
    return { startedAt: createdAt }
  }

  // MARK: - Hán Việt

  private hanVietChecked = false
  /** Catalogue size at the last dictionary import; a sync that adds words re-imports. */
  private hanVietCatalogueSize = -1

  /**
   * Hán Việt for a catalogue word, read from the bundled dictionary (no network). The
   * import runs on first use and keeps only the catalogue's words.
   */
  hanViet(word: string): { word: string; han: string; reading: string; mean: string } | null {
    // The whole Mazii-sourced block (Hán Việt, kanji breakdown, Vietnamese senses) is one
    // setting: off means nothing is shown and nothing is fetched.
    if (!this.appSettings.maziiIntegration) {
      return null
    }
    const db = this.store?.db
    if (db === undefined || word === '') {
      return null
    }
    try {
      if (!this.hanVietChecked || this.hanVietCatalogueSize !== this.subjects.size) {
        const words = [...this.subjects.values()].map((subject) => subject.japanese)
        // Nothing to import before the catalogue is there (e.g. right after launch).
        if (words.length > 0) {
          const rows = ensureHanViet(db, words)
          this.hanVietChecked = true
          this.hanVietCatalogueSize = this.subjects.size
          if (rows > 0) {
            logInfo('hanviet imported', { rows })
          }
        }
      }
      const entry = lookupHanViet(db, word)
      return entry === undefined
        ? null
        : { word, han: entry.han, reading: entry.reading, mean: entry.mean ?? '' }
    } catch (error) {
      this.hanVietChecked = true
      logWarn('hanviet lookup failed', { error: error instanceof Error ? error.message : String(error) })
      return null
    }
  }

  /** WaniKani's primary reading of a subject, used to check what Mazii returned. */
  private readingOf(word: string): string | undefined {
    for (const subject of this.subjects.values()) {
      if (subject.japanese !== word) {
        continue
      }
      return (
        subject.readings.find((reading) => reading.isPrimary)?.reading ??
        subject.readings[0]?.reading
      )
    }
    return undefined
  }

  /** In-flight Mazii lookups: two questions about the same word share one request. */
  private hanVietPending = new Map<
    string,
    Promise<{ word: string; han: string; reading: string; mean: string } | null>
  >()

  /**
   * Hán Việt for showing on screen: the bundled dictionary first (no network), then the
   * cache of earlier Mazii answers, and only then Mazii's own API. A word Mazii has nothing
   * for is remembered as a miss for MAZII_MISS_TTL_SECONDS; a failed request is not cached,
   * so being offline never poisons the cache.
   */
  async hanVietOnline(
    word: string,
  ): Promise<{ word: string; han: string; reading: string; mean: string } | null> {
    if (!this.appSettings.maziiIntegration) {
      return null
    }
    const local = this.hanViet(word)
    if (local !== null) {
      return local
    }
    const db = this.store?.db
    if (db === undefined || word === '' || !hasKanji(word)) {
      return null
    }
    try {
      // Single kanji the dictionary has no word entry for: use the per-kanji table derived
      // from the compounds (壊 -> HOẠI), no network needed.
      const fromKanji = lookupHanVietKanji(db, word)
      if (fromKanji !== undefined) {
        return { word, han: fromKanji, reading: '', mean: '' }
      }
      const cached = lookupRemoteHanViet(db, word)
      if (cached !== undefined) {
        const age = Math.trunc(Date.now() / 1000) - cached.fetchedAt
        if (cached.han !== '') {
          return { word, han: cached.han, reading: cached.reading, mean: cached.mean }
        }
        if (age < MAZII_MISS_TTL_SECONDS) {
          return null
        }
      }
    } catch (error) {
      logWarn('hanviet: remote cache unreadable', {
        error: error instanceof Error ? error.message : String(error),
      })
      return null
    }
    if (maziiDisabled()) {
      return null
    }
    const pending = this.hanVietPending.get(word)
    if (pending !== undefined) {
      return pending
    }
    const lookup = (async () => {
      try {
        const entry = await fetchMaziiHanViet(word, this.maziiFetch, this.readingOf(word))
        saveRemoteHanViet(db, word, entry)
        if (entry !== null) {
          logInfo('hanviet from mazii', { word, han: entry.han })
          return { word, han: entry.han, reading: entry.reading, mean: entry.mean ?? '' }
        }
        return null
      } catch (error) {
        logWarn('hanviet: mazii lookup failed', {
          word,
          error: error instanceof Error ? error.message : String(error),
        })
        return null
      } finally {
        this.hanVietPending.delete(word)
      }
    })()
    this.hanVietPending.set(word, lookup)
    return lookup
  }

  // MARK: - Review session

  private reviewFlow?: ReviewFlow
  private lastSendError?: string

  /** Builds a review session from the due queue (meaning + reading per subject). */
  startReview(): ReviewState {
    const due = this.queue('reviews')
    const ordered =
      this.appSettings.reviewOrder === 'random'
        ? shuffle(due, this.random)
        : [...due].sort(
            (left, right) => left.level - right.level || left.subjectId - right.subjectId,
          )

    const limited = this.appSettings.reviewItemsLimitEnabled
      ? ordered.slice(0, this.appSettings.reviewItemsLimit)
      : ordered

    const items: EngineItem[] = limited.map((entry) => ({
      assignmentId: entry.assignmentId,
      subjectId: entry.subjectId,
      tasks: entry.primaryReading === undefined ? ['meaning'] : ['meaning', 'reading'],
      srsStage: entry.srsStage,
      reading: entry.primaryReading,
    }))

    this.reviewFlow = new ReviewFlow({
      items,
      engineOptions: {
        groupTasks: this.appSettings.groupMeaningReading,
        batchSize: this.appSettings.reviewBatchSize,
        meaningFirst: this.appSettings.meaningFirst,
        random: this.random,
      },
      subjectOf: (subjectId) => this.subjects.get(subjectId),
      grade: (question, rawAnswer) => this.answer(question.subjectId, question.taskType, rawAnswer),
      onComplete: (item, wrongs) => {
        void this.completeReviewItem(item, wrongs)
      },
      onWrong: (question, rawAnswer) => {
        this.recordMistake(question.subjectId, question.taskType, rawAnswer)
      },
    })
    return this.reviewFlow.state()
  }

  /** Sends POST /reviews for a finished subject and drops it from the local queue. */
  private async completeReviewItem(
    item: EngineItem,
    wrongs: { meaning: number; reading: number },
  ): Promise<void> {
    await this.sendProgress({
      assignmentId: item.assignmentId,
      isLesson: false,
      meaningWrongCount: wrongs.meaning,
      readingWrongCount: wrongs.reading,
      createdAt: Math.trunc(Date.now() / 1000),
    })
    this.assignments.delete(item.assignmentId)
    this.store?.deleteAssignments([item.assignmentId])
  }

  private requireFlow(): ReviewFlow {
    if (this.reviewFlow === undefined) {
      throw new Error('no review session started')
    }
    return this.reviewFlow
  }

  reviewState(): ReviewState {
    return this.requireFlow().state()
  }

  reviewAnswer(
    rawAnswer: string,
  ): { state: ReviewState; result: AnswerResult; accepted: boolean; sendError?: string } {
    return { ...this.requireFlow().answer(rawAnswer), sendError: this.lastSendError }
  }

  reviewUndo(): ReviewState {
    return this.requireFlow().undo()
  }

  /** "I was right": the last wrong answer is regraded as correct (iOS override). */
  reviewOverride(): { state: ReviewState; overridden: boolean } {
    return this.requireFlow().override()
  }

  reviewWrapUp(): ReviewState {
    // Wrong subjects first, plus the configured number of random subjects not seen yet.
    return this.requireFlow().wrapUp(this.appSettings.wrapUpExtraItems)
  }

  reviewSummary(): ReviewSummary & { missed: MissedItem[] } {
    const flow = this.requireFlow()
    const summary = flow.summary()
    const missed: MissedItem[] = []
    for (const wrong of summary.wrongCounts) {
      const item = flow.itemFor(wrong.assignmentId)
      const subject = item === undefined ? undefined : this.subjects.get(item.subjectId)
      if (item === undefined || subject === undefined) {
        continue
      }
      missed.push({
        assignmentId: wrong.assignmentId,
        subjectId: item.subjectId,
        japanese: subject.japanese,
        type: subjectTypeOf(subject),
        primaryMeaning: subject.meanings?.[0]?.meaning ?? '',
        primaryReading: subject.readings?.[0]?.reading,
        task: wrong.task,
        count: wrong.count,
        srsStage: item.srsStage ?? 0,
        stageName: stageName((item.srsStage ?? SrsStage.unlocking) as SrsStage),
      })
    }
    return { ...summary, missed }
  }

  endReview(): void {
    this.reviewFlow = undefined
  }
}
