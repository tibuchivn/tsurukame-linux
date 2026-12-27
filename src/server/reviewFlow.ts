// The per-session review flow, extracted from Session: it owns the ReviewEngine
// lifecycle (start → question → grade → undo/override/wrap-up → summary → end) and
// leaves storage, sync and queue building to the session it belongs to.
import type { ParsedSubject } from '../api/parse.js'
import { subjectTypeOf } from '../api/parse.js'
import type { AnswerResult, TaskType } from '../srs/types.js'
import {
  ReviewEngine,
  type EngineItem,
  type ReviewSummary,
} from '../srs/reviewEngine.js'
import { stageName, type SrsStage } from '../srs/srsStage.js'

export interface ReviewQuestion {
  assignmentId: number
  subjectId: number
  taskType: TaskType
  japanese: string
  type: 'radical' | 'kanji' | 'vocabulary'
  level: number
  /** WaniKani SRS stage number (0–9) and its name, e.g. 3 / "Apprentice III". */
  srsStage: number
  stageName: string
  /** Primary reading (WaniKani's), absent for radicals. */
  reading?: string
  /** How many times this exact task was already answered wrong. */
  wrongSoFar: number
}

export interface ReviewState {
  total: number
  completed: number
  remaining: number
  finished: boolean
  wrappingUp: boolean
  /** "I was right" is available: the previous answer was a first-attempt wrong. */
  canOverride: boolean
  /** Subjects left in the wrap-up queue while wrapping up (0 otherwise). */
  wrapUpLeft: number
  /** Answers graded so far, how many were right, and the live percentage. */
  answered: number
  correct: number
  accuracy: number
  question: ReviewQuestion | null
}

export interface ReviewFlowOptions {
  items: EngineItem[]
  /** Passed straight to the engine (groupMeaningReading / reviewBatchSize / meaningFirst). */
  engineOptions?: {
    groupTasks?: boolean
    batchSize?: number
    meaningFirst?: boolean
    random?: () => number
  }
  /** Subject lookup for rendering the question. */
  subjectOf: (subjectId: number) => ParsedSubject | undefined
  /** Grades one answer through the ported AnswerChecker. */
  grade: (question: ReviewQuestion, rawAnswer: string) => AnswerResult
  /** Called when a subject is finished (the session sends progress). */
  onComplete: (item: EngineItem, wrongs: { meaning: number; reading: number }) => void
  /** Called for every wrong answer, with what the user typed (for recent mistakes). */
  onWrong?: (question: ReviewQuestion, rawAnswer: string) => void
}

export class ReviewFlow {
  private readonly engine: ReviewEngine
  private readonly options: ReviewFlowOptions

  constructor(options: ReviewFlowOptions) {
    this.options = options
    this.engine = new ReviewEngine(
      options.items,
      (item, wrongs) => {
        this.options.onComplete(item, wrongs)
      },
      options.engineOptions ?? {},
    )
  }

  currentQuestion(): ReviewQuestion | null {
    const task = this.engine.current()
    if (task === null) {
      return null
    }
    const subject = this.options.subjectOf(task.item.subjectId)
    if (subject === undefined) {
      return null
    }
    const wrongs = this.engine.wrongsFor(task.item.assignmentId)
    return {
      assignmentId: task.item.assignmentId,
      subjectId: task.item.subjectId,
      taskType: task.task,
      japanese: subject.japanese,
      type: subjectTypeOf(subject),
      level: subject.level,
      srsStage: task.item.srsStage ?? 0,
      stageName: stageName((task.item.srsStage ?? 0) as SrsStage),
      reading: task.item.reading,
      wrongSoFar: task.task === 'meaning' ? wrongs.meaning : wrongs.reading,
    }
  }

  state(): ReviewState {
    return {
      total: this.engine.total,
      completed: this.engine.completed,
      remaining: this.engine.remaining,
      finished: this.engine.isFinished,
      wrappingUp: this.engine.isWrappingUp,
      wrapUpLeft: this.engine.wrapUpLeft,
      canOverride: this.engine.canOverride(),
      answered: this.engine.answeredCount,
      correct: this.engine.correctCount,
      accuracy:
        this.engine.answeredCount === 0
          ? 100
          : Math.trunc((this.engine.correctCount / this.engine.answeredCount) * 100),
      question: this.currentQuestion(),
    }
  }

  /**
   * Grades one answer and advances. Wrong answers re-queue the task, so the subject
   * comes back before the session ends — same as the iOS session.
   */
  answer(rawAnswer: string): { state: ReviewState; result: AnswerResult; accepted: boolean } {
    const question = this.currentQuestion()
    if (question === null) {
      return { state: this.state(), result: { result: 'incorrect', ranges: [] }, accepted: false }
    }

    const result = this.options.grade(question, rawAnswer)
    const accepted = result.result === 'precise' || result.result === 'imprecise'
    if (!accepted) {
      this.options.onWrong?.(question, rawAnswer)
    }
    this.engine.answer(accepted)

    return { state: this.state(), result, accepted }
  }

  undo(): ReviewState {
    this.engine.undo()
    return this.state()
  }

  /** "I was right": the last wrong answer is regraded as correct (iOS override). */
  override(): { state: ReviewState; overridden: boolean } {
    const applied = this.engine.canOverride()
    this.engine.override()
    return { state: this.state(), overridden: applied }
  }

  wrapUp(extraItems = 0): ReviewState {
    this.engine.wrapUp(extraItems)
    return this.state()
  }

  summary(): ReviewSummary {
    return this.engine.summary()
  }

  /** The engine item behind an assignment id (used to label the summary). */
  itemFor(assignmentId: number): EngineItem | undefined {
    return this.options.items.find((item) => item.assignmentId === assignmentId)
  }
}
