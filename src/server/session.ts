// App session: holds the token, the cached catalogue and the derived queues.
// This is the seam the UI talks to; a Tauri/Electron shell only has to host it.
import { WaniKaniClient } from '../api/client.js'
import type { Assignment, ParsedSubject, StudyMaterial, User } from '../api/parse.js'
import type { AnswerResult, TaskType } from '../srs/types.js'
import { checkAnswer, normalizedString } from '../srs/answerChecker.js'
import { convertKanaText } from '../srs/kanaInput.js'
import { parseFormattedText, type FormattedSegment } from '../srs/markup.js'
import { ReviewEngine, type EngineItem, type ReviewSummary } from '../srs/reviewEngine.js'
import type { QueueAssignment, QueueSettings } from '../srs/reviewItem.js'
import {
  DEFAULT_QUEUE_SETTINGS,
  readyForBurnedReview,
  readyForLessons,
  readyForReview,
  sortForLessons,
} from '../srs/reviewItem.js'
import { SrsStage, stageName } from '../srs/srsStage.js'
import { DEMO_ASSIGNMENTS, DEMO_SUBJECTS, DEMO_USER } from './demoData.js'
import { parseAssignment, parseSubject, parseUser } from '../api/parse.js'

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
  dueSubjects: QueueEntry[]
}

export interface ReviewQuestion {
  assignmentId: number
  subjectId: number
  taskType: TaskType
  japanese: string
  type: 'radical' | 'kanji' | 'vocabulary'
  level: number
  /** How many times this exact task was already answered wrong. */
  wrongSoFar: number
}

export interface ReviewState {
  total: number
  completed: number
  remaining: number
  finished: boolean
  wrappingUp: boolean
  question: ReviewQuestion | null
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

export class Session {
  private client?: WaniKaniClient
  private user?: User
  private subjects = new Map<number, ParsedSubject>()
  private assignments = new Map<number, Assignment>()
  private studyMaterials = new Map<number, StudyMaterial>()
  private readonly demo: boolean
  private readonly settings: QueueSettings
  private lastSync?: string

  constructor(options: { demo?: boolean; settings?: QueueSettings } = {}) {
    this.demo = options.demo ?? false
    this.settings = options.settings ?? DEFAULT_QUEUE_SETTINGS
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
      return
    }

    const client = new WaniKaniClient({ token })
    this.user = await client.user()
    this.client = client
    await this.sync()
  }

  logout(): void {
    this.client = undefined
    this.user = undefined
    this.subjects.clear()
    this.assignments.clear()
    this.studyMaterials.clear()
  }

  private loadSubjects(subjects: ParsedSubject[]): void {
    this.subjects.clear()
    for (const subject of subjects) {
      this.subjects.set(subject.id, subject)
    }
  }

  /** Fills the local cache; `updatedAfter` is threaded through for incremental syncs. */
  async sync(): Promise<{ subjects: number; assignments: number; updatedAt: string }> {
    if (this.client === undefined) {
      throw new Error('not logged in')
    }
    const subjectResult = await this.client.subjects()
    this.loadSubjects(subjectResult.subjects)

    const assignmentResult = await this.client.assignments()
    this.assignments.clear()
    for (const assignment of assignmentResult.assignments) {
      this.assignments.set(assignment.id, assignment)
    }

    const studyResult = await this.client.studyMaterials()
    this.studyMaterials.clear()
    for (const material of studyResult.studyMaterials) {
      this.studyMaterials.set(material.subjectId, material)
    }

    this.lastSync = new Date().toISOString()

    return {
      subjects: this.subjects.size,
      assignments: this.assignments.size,
      updatedAt: assignmentResult.updatedAt,
    }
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
        subjectType: subject.objectType === 'kana_vocabulary' ? 'vocabulary' : subject.objectType,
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
      dueSubjects: reviews.slice(0, 12).map((item) => this.toEntry(item.assignment)),
    }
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
      type: subject.objectType === 'kana_vocabulary' ? 'vocabulary' : subject.objectType,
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
      type: subject.objectType === 'kana_vocabulary' ? 'vocabulary' : subject.objectType,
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
    return checkAnswer(
      normalizedString(typed, taskType),
      subject,
      this.studyMaterials.get(subjectId),
      taskType,
      source,
    )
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
    if (this.client !== undefined) {
      await this.client.sendProgress({
        assignmentId,
        isLesson: true,
        meaningWrongCount: 0,
        readingWrongCount: 0,
        createdAt,
      })
    }
    this.assignments.set(assignmentId, { ...assignment, startedAt: createdAt })
    return { startedAt: createdAt }
  }

  // MARK: - Review session

  private reviewEngine?: ReviewEngine
  private lastSendError?: string

  /** Builds a review session from the due queue (meaning + reading per subject). */
  startReview(): ReviewState {
    const items: EngineItem[] = this.queue('reviews').map((entry) => ({
      assignmentId: entry.assignmentId,
      subjectId: entry.subjectId,
      tasks: entry.primaryReading === undefined ? ['meaning'] : ['meaning', 'reading'],
    }))

    this.reviewEngine = new ReviewEngine(items, (item, wrongs) => {
      void this.completeReviewItem(item, wrongs)
    })
    return this.reviewState()
  }

  /** Sends POST /reviews for a finished subject and drops it from the local queue. */
  private async completeReviewItem(
    item: EngineItem,
    wrongs: { meaning: number; reading: number },
  ): Promise<void> {
    try {
      if (this.client !== undefined) {
        await this.client.sendProgress({
          assignmentId: item.assignmentId,
          isLesson: false,
          meaningWrongCount: wrongs.meaning,
          readingWrongCount: wrongs.reading,
          createdAt: Math.trunc(Date.now() / 1000),
        })
      }
      this.assignments.delete(item.assignmentId)
      this.lastSendError = undefined
    } catch (error) {
      this.lastSendError = error instanceof Error ? error.message : String(error)
    }
  }

  private requireEngine(): ReviewEngine {
    if (this.reviewEngine === undefined) {
      throw new Error('no review session started')
    }
    return this.reviewEngine
  }

  private question(): ReviewQuestion | null {
    const task = this.requireEngine().current()
    if (task === null) {
      return null
    }
    const subject = this.subjects.get(task.item.subjectId)
    if (subject === undefined) {
      return null
    }
    const wrongs = this.requireEngine().wrongsFor(task.item.assignmentId)
    return {
      assignmentId: task.item.assignmentId,
      subjectId: task.item.subjectId,
      taskType: task.task,
      japanese: subject.japanese,
      type: subject.objectType === 'kana_vocabulary' ? 'vocabulary' : subject.objectType,
      level: subject.level,
      wrongSoFar: task.task === 'meaning' ? wrongs.meaning : wrongs.reading,
    }
  }

  reviewState(): ReviewState {
    const engine = this.requireEngine()
    return {
      total: engine.total,
      completed: engine.completed,
      remaining: engine.remaining,
      finished: engine.isFinished,
      wrappingUp: engine.isWrappingUp,
      question: this.question(),
    }
  }

  /**
   * Grades one review answer and advances. Wrong answers re-queue the task, so the
   * subject comes back before the session ends — same as the iOS session.
   */
  reviewAnswer(
    rawAnswer: string,
  ): { state: ReviewState; result: AnswerResult; accepted: boolean; sendError?: string } {
    const engine = this.requireEngine()
    const question = this.question()
    if (question === null) {
      return {
        state: this.reviewState(),
        result: { result: 'incorrect', ranges: [] },
        accepted: false,
        sendError: this.lastSendError,
      }
    }

    const result = this.answer(question.subjectId, question.taskType, rawAnswer)
    const accepted = result.result === 'precise' || result.result === 'imprecise'
    engine.answer(accepted)

    return {
      state: this.reviewState(),
      result,
      accepted,
      sendError: this.lastSendError,
    }
  }

  reviewUndo(): ReviewState {
    this.requireEngine().undo()
    return this.reviewState()
  }

  reviewWrapUp(): ReviewState {
    this.requireEngine().wrapUp()
    return this.reviewState()
  }

  reviewSummary(): ReviewSummary {
    return this.requireEngine().summary()
  }

  endReview(): void {
    this.reviewEngine = undefined
  }
}
