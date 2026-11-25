// Queue eligibility rules, ported from ios/ReviewItem.swift.
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_QUEUE_SETTINGS,
  ReviewItem,
  isBurned,
  isLessonStage,
  isLocked,
  isReviewStage,
  readyForAlreadyPassedApprenticeReview,
  readyForBurnedReview,
  readyForLeechReview,
  readyForLessons,
  readyForRecentMistakesReview,
  readyForRecentLessonReview,
  readyForReview,
  sortForLessons,
  type FilterContext,
  type QueueAssignment,
  type QueueSettings,
} from '../src/srs/reviewItem.js'
import { SrsStage } from '../src/srs/srsStage.js'

function assignment(overrides: Partial<QueueAssignment> = {}): QueueAssignment {
  return {
    id: 1,
    subjectId: 100,
    subjectType: 'kanji',
    srsStageNumber: SrsStage.apprentice1,
    availableAt: 1_700_000_000,
    isKanaOnlyVocab: false,
    level: 3,
    ...overrides,
  }
}

function context(overrides: Partial<FilterContext> = {}): FilterContext {
  return {
    settings: DEFAULT_QUEUE_SETTINGS,
    hasUser: true,
    isValidSubject: () => true,
    now: () => 1_800_000_000,
    ...overrides,
  }
}

describe('assignment predicates', () => {
  it('detects locked assignments without an srs stage', () => {
    expect(isLocked(assignment({ srsStageNumber: undefined }))).toBe(true)
    expect(isLocked(assignment())).toBe(false)
  })

  it('detects lesson stage: unlocking and not started', () => {
    expect(isLessonStage(assignment({ srsStageNumber: SrsStage.unlocking }))).toBe(true)
    expect(
      isLessonStage(assignment({ srsStageNumber: SrsStage.unlocking, startedAt: 1_700_000_100 })),
    ).toBe(false)
    expect(isLessonStage(assignment({ srsStageNumber: SrsStage.apprentice1 }))).toBe(false)
  })

  it('detects review stage as unlocked with an available date', () => {
    expect(isReviewStage(assignment())).toBe(true)
    expect(isReviewStage(assignment({ availableAt: undefined }))).toBe(false)
    expect(isReviewStage(assignment({ srsStageNumber: undefined }))).toBe(false)
  })

  it('detects burned assignments', () => {
    expect(isBurned(assignment({ srsStageNumber: SrsStage.burned }))).toBe(true)
    expect(isBurned(assignment())).toBe(false)
  })
})

describe('readyFor* queues', () => {
  it('returns nothing before the user info is cached', () => {
    expect(readyForReview([assignment()], context({ hasUser: false }))).toEqual([])
  })

  it('skips assignments whose subject is missing locally', () => {
    const items = readyForReview([assignment()], context({ isValidSubject: () => false }))
    expect(items).toEqual([])
  })

  it('hides kana-only vocabulary unless the setting is on', () => {
    const kanaOnly = assignment({ id: 2, subjectId: 101, isKanaOnlyVocab: true })
    const settings: QueueSettings = { ...DEFAULT_QUEUE_SETTINGS, showKanaOnlyVocab: false }
    expect(readyForReview([kanaOnly], context({ settings }))).toEqual([])
    expect(readyForReview([kanaOnly], context())).toHaveLength(1)
  })

  it('only includes reviews whose available_at has passed', () => {
    const due = assignment({ id: 1, availableAt: 1_799_999_999 })
    const future = assignment({ id: 2, availableAt: 1_800_000_001 })
    const items = readyForReview([due, future], context())
    expect(items.map((item) => item.assignment.id)).toEqual([1])
  })

  it('includes locked-free review stages for mistakes and lesson reviews regardless of time', () => {
    const future = assignment({ availableAt: 1_800_000_001 })
    expect(readyForRecentMistakesReview([future], context())).toHaveLength(1)
    expect(readyForRecentLessonReview([future], context())).toHaveLength(1)
    // Not a review stage when there is no available_at.
    expect(readyForRecentLessonReview([assignment({ availableAt: undefined })], context())).toEqual([])
  })

  it('selects passed apprentice items below Guru I', () => {
    const apprentice = assignment({ id: 1, passedAt: 1_700_000_000, srsStageNumber: SrsStage.apprentice4 })
    const guru = assignment({ id: 2, passedAt: 1_700_000_000, srsStageNumber: SrsStage.guru1 })
    const notPassed = assignment({ id: 3, srsStageNumber: SrsStage.apprentice2 })
    const items = readyForAlreadyPassedApprenticeReview([apprentice, guru, notPassed], context())
    expect(items.map((item) => item.assignment.id)).toEqual([1])
  })

  it('selects leeches (passed, not burned) and burned items separately', () => {
    const passed = assignment({ id: 1, passedAt: 1_700_000_000 })
    const burned = assignment({ id: 2, passedAt: 1_700_000_000, burnedAt: 1_750_000_000, srsStageNumber: SrsStage.burned })
    expect(readyForLeechReview([passed, burned], context()).map((item) => item.assignment.id)).toEqual([1])
    expect(readyForBurnedReview([passed, burned], context()).map((item) => item.assignment.id)).toEqual([2])
  })

  it('selects lesson-stage assignments', () => {
    const lesson = assignment({ id: 1, srsStageNumber: SrsStage.unlocking, availableAt: undefined })
    const review = assignment({ id: 2 })
    expect(readyForLessons([lesson, review], context()).map((item) => item.assignment.id)).toEqual([1])
  })
})

describe('lesson ordering', () => {
  it('orders by level ascending, then subject type, then subject id', () => {
    const items = [
      new ReviewItem(assignment({ id: 1, level: 5, subjectType: 'vocabulary', subjectId: 3 })),
      new ReviewItem(assignment({ id: 2, level: 3, subjectType: 'vocabulary', subjectId: 9 })),
      new ReviewItem(assignment({ id: 3, level: 3, subjectType: 'radical', subjectId: 8 })),
      new ReviewItem(assignment({ id: 4, level: 3, subjectType: 'radical', subjectId: 2 })),
    ]
    const sorted = sortForLessons(items, DEFAULT_QUEUE_SETTINGS)
    expect(sorted.map((item) => item.assignment.id)).toEqual([4, 3, 2, 1])
  })

  it('reverses the level order when prioritizeCurrentLevel is on', () => {
    const settings: QueueSettings = { ...DEFAULT_QUEUE_SETTINGS, prioritizeCurrentLevel: true }
    const items = [
      new ReviewItem(assignment({ id: 1, level: 3 })),
      new ReviewItem(assignment({ id: 2, level: 5 })),
    ]
    expect(sortForLessons(items, settings).map((item) => item.assignment.id)).toEqual([2, 1])
  })

  it('respects a custom lesson order', () => {
    const settings: QueueSettings = {
      ...DEFAULT_QUEUE_SETTINGS,
      lessonOrder: ['vocabulary', 'kanji', 'radical'],
    }
    const items = [
      new ReviewItem(assignment({ id: 1, subjectType: 'radical', level: 3 })),
      new ReviewItem(assignment({ id: 2, subjectType: 'vocabulary', level: 3 })),
      new ReviewItem(assignment({ id: 3, subjectType: 'kanji', level: 3 })),
    ]
    expect(sortForLessons(items, settings).map((item) => item.assignment.id)).toEqual([2, 3, 1])
  })
})

describe('ReviewItem attempt state', () => {
  it('tracks attempts and resets them', () => {
    const item = new ReviewItem(assignment())
    expect(item.hasAttempts()).toBe(false)
    item.answeredMeaning = true
    expect(item.hasAttempts()).toBe(true)
    item.reset()
    expect(item.hasAttempts()).toBe(false)

    const wrong = new ReviewItem(assignment())
    wrong.readingWrongCount = 2
    expect(wrong.hasAttempts()).toBe(true)
  })
})
