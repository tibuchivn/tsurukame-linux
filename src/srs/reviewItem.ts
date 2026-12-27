// Port of ios/ReviewItem.swift (Apache-2.0, David Sansome): which assignments are
// eligible for which queue, and lesson ordering.
import { SrsStage } from './srsStage.js'

export type SubjectType = 'radical' | 'kanji' | 'vocabulary'

/** The subset of TKMAssignment the queue rules read. */
export interface QueueAssignment {
  id: number
  subjectId: number
  subjectType: SubjectType
  /** Absent means the assignment has never been unlocked (`isLocked`). */
  srsStageNumber?: number
  availableAt?: number
  startedAt?: number
  passedAt?: number
  burnedAt?: number
  isKanaOnlyVocab: boolean
  level: number
}

export function isLocked(assignment: QueueAssignment): boolean {
  return assignment.srsStageNumber === undefined
}

export function isLessonStage(assignment: QueueAssignment): boolean {
  return (
    !isLocked(assignment) &&
    assignment.startedAt === undefined &&
    assignment.srsStageNumber === SrsStage.unlocking
  )
}

export function isReviewStage(assignment: QueueAssignment): boolean {
  return !isLocked(assignment) && assignment.availableAt !== undefined
}

export function isBurned(assignment: QueueAssignment): boolean {
  return assignment.srsStageNumber === SrsStage.burned
}

export function hasPassedAt(assignment: QueueAssignment): boolean {
  return assignment.passedAt !== undefined
}

export function hasBurnedAt(assignment: QueueAssignment): boolean {
  return assignment.burnedAt !== undefined
}

export interface QueueSettings {
  showKanaOnlyVocab: boolean
  prioritizeCurrentLevel: boolean
  lessonOrder: SubjectType[]
}

export const DEFAULT_QUEUE_SETTINGS: QueueSettings = {
  showKanaOnlyVocab: true,
  prioritizeCurrentLevel: false,
  lessonOrder: ['radical', 'kanji', 'vocabulary'],
}

export interface FilterContext {
  settings: QueueSettings
  /** False when the user is not logged in yet (`getUserInfo() == nil`). */
  hasUser: boolean
  /** Local cache hit for the assignment's subject. */
  isValidSubject: (subjectId: number) => boolean
  /** Injectable clock (seconds); defaults to Date.now(). */
  now?: () => number
}

export class ReviewItem {
  readonly assignment: QueueAssignment
  answeredReading = false
  answeredMeaning = false
  meaningWrongCount = 0
  readingWrongCount = 0
  /** Seconds the item waits before resurfacing (0 = immediately). */
  returnDelay = 0

  constructor(assignment: QueueAssignment) {
    this.assignment = assignment
  }

  hasAttempts(): boolean {
    return this.meaningWrongCount > 0 || this.readingWrongCount > 0 || this.answeredMeaning || this.answeredReading
  }

  reset(): void {
    this.meaningWrongCount = 0
    this.readingWrongCount = 0
    this.answeredMeaning = false
    this.answeredReading = false
  }

  private subjectTypeIndex(settings: QueueSettings): number {
    const index = settings.lessonOrder.indexOf(this.assignment.subjectType)
    return index === -1 ? 0 : index
  }

  /** Port of `compareForLessons(other:)` — returns true when `this` sorts first. */
  compareForLessons(other: ReviewItem, settings: QueueSettings): boolean {
    if (this.assignment.level < other.assignment.level) {
      return settings.prioritizeCurrentLevel ? false : true
    }
    if (this.assignment.level > other.assignment.level) {
      return settings.prioritizeCurrentLevel ? true : false
    }

    const myIndex = this.subjectTypeIndex(settings)
    const otherIndex = other.subjectTypeIndex(settings)
    if (myIndex < otherIndex) {
      return true
    }
    if (myIndex > otherIndex) {
      return false
    }
    return this.assignment.subjectId <= other.assignment.subjectId
  }
}

function filterReadyItems(
  assignments: QueueAssignment[],
  context: FilterContext,
  isIncluded: (assignment: QueueAssignment) => boolean,
): ReviewItem[] {
  const items: ReviewItem[] = []
  if (!context.hasUser) {
    return items
  }

  for (const assignment of assignments) {
    if (!context.isValidSubject(assignment.subjectId)) {
      continue
    }
    if (!context.settings.showKanaOnlyVocab && assignment.isKanaOnlyVocab) {
      continue
    }
    if (!isIncluded(assignment)) {
      continue
    }
    items.push(new ReviewItem(assignment))
  }
  return items
}

export function readyForReview(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  const now = context.now ?? (() => Date.now() / 1000)
  return filterReadyItems(
    assignments,
    context,
    (assignment) => isReviewStage(assignment) && assignment.availableAt! < now(),
  )
}

/**
 * Reviews that are scheduled but not due yet (`available_at` in the future), in review
 * stages only. Used by the dashboard forecast; `now` is injectable for tests.
 */
export function upcomingReviews(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  const now = context.now ?? (() => Date.now() / 1000)
  return filterReadyItems(
    assignments,
    context,
    (assignment) =>
      isReviewStage(assignment) && !isBurned(assignment) && assignment.availableAt! >= now(),
  )
}

export function readyForRecentMistakesReview(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  return filterReadyItems(assignments, context, isReviewStage)
}

export function readyForRecentLessonReview(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  return filterReadyItems(assignments, context, isReviewStage)
}

export function readyForAlreadyPassedApprenticeReview(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  return filterReadyItems(
    assignments,
    context,
    (assignment) =>
      hasPassedAt(assignment) &&
      assignment.srsStageNumber !== undefined &&
      assignment.srsStageNumber < SrsStage.guru1,
  )
}

export function readyForLeechReview(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  return filterReadyItems(
    assignments,
    context,
    (assignment) => hasPassedAt(assignment) && !hasBurnedAt(assignment),
  )
}

export function readyForBurnedReview(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  return filterReadyItems(assignments, context, isBurned)
}

export function readyForLessons(
  assignments: QueueAssignment[],
  context: FilterContext,
): ReviewItem[] {
  return filterReadyItems(assignments, context, isLessonStage)
}

/** Sorts a lesson queue with the original comparator (insertion order kept for ties). */
export function sortForLessons(items: ReviewItem[], settings: QueueSettings): ReviewItem[] {
  return [...items].sort((a, b) => {
    if (a.compareForLessons(b, settings)) {
      return -1
    }
    if (b.compareForLessons(a, settings)) {
      return 1
    }
    return 0
  })
}
