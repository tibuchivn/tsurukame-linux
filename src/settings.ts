// App settings. The iOS app keeps these in UserDefaults (Settings.swift, 36 keys);
// this port stores the ones that change behaviour in a JSON file under
// $XDG_CONFIG_HOME/tsurukame/settings.json. Anki mode is intentionally not ported.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

import type { SubjectType } from './srs/reviewItem.js'

export type ReviewOrder = 'random' | 'level'

/** UI language; 'vi' is the primary locale, 'en' the complete second one. */
export type UiLocale = 'vi' | 'en'

export interface AppSettings {
  /** Show kana-only vocabulary in reviews/lessons (iOS: showKanaOnlyVocab). */
  showKanaOnlyVocab: boolean
  /** Put the current level first in the lesson queue (iOS: prioritizeCurrentLevel). */
  prioritizeCurrentLevel: boolean
  /** Lesson ordering by subject type (iOS: lessonOrder). */
  lessonOrder: SubjectType[]
  /** Ask meaning+reading back-to-back for one subject (iOS: groupMeaningReading). */
  groupMeaningReading: boolean
  /** Items per review batch (iOS: reviewBatchSize), clamped 1..10. */
  reviewBatchSize: number
  /** Ask the meaning before the reading (iOS: meaningFirst). */
  meaningFirst: boolean
  /** Lessons per session (iOS: lessonBatchSize), clamped 1..15. */
  lessonBatchSize: number
  /** Cap how many due items one session pulls in (iOS: reviewItemsLimit*). */
  reviewItemsLimitEnabled: boolean
  reviewItemsLimit: number
  /** Reject "almost right" answers instead of accepting them (iOS: exactMatch). */
  exactMatch: boolean
  /** Show accuracy in the review summary (iOS: showReviewAccuracy). */
  showReviewAccuracy: boolean
  /** Play the first audio automatically on the lesson card (iOS: playAudioAutomatically). */
  playAudioAutomatically: boolean
  /** Blur example sentences until clicked (iOS: blurContextSentences). */
  blurContextSentences: boolean
  /** Japanese text scale (iOS: fontSize), 0.8..2.0. */
  fontSize: number
  /** Due-review selection order (iOS: reviewOrder). */
  reviewOrder: ReviewOrder
  /**
   * Extra random subjects added to the wrap-up queue on top of the ones answered wrong
   * (port-only; the iOS app ends as soon as the current batch is done). Clamped 0..50.
   */
  wrapUpExtraItems: number
  /**
   * Mazii integration (port-only): Hán Việt, per-kanji breakdown and Vietnamese senses,
   * from the bundled Mazii dictionary and the Mazii API fallback. Off hides all of it.
   */
  maziiIntegration: boolean
  /** Interface language (not an iOS setting — the port ships two locales). */
  uiLocale: UiLocale
}

export const DEFAULT_SETTINGS: AppSettings = {
  showKanaOnlyVocab: true,
  prioritizeCurrentLevel: false,
  lessonOrder: ['radical', 'kanji', 'vocabulary'],
  groupMeaningReading: true,
  reviewBatchSize: 5,
  meaningFirst: true,
  lessonBatchSize: 5,
  reviewItemsLimitEnabled: false,
  reviewItemsLimit: 15,
  exactMatch: false,
  showReviewAccuracy: true,
  playAudioAutomatically: false,
  blurContextSentences: true,
  fontSize: 1,
  reviewOrder: 'random',
  wrapUpExtraItems: 5,
  maziiIntegration: false,
  uiLocale: 'vi',
}

export const MIN_REVIEW_BATCH = 1
export const MAX_REVIEW_BATCH = 10
export const MIN_LESSON_BATCH = 1
export const MAX_LESSON_BATCH = 15
export const MIN_ITEMS_LIMIT = 1
export const MAX_ITEMS_LIMIT = 100
export const MIN_WRAP_UP_EXTRA = 0
export const MAX_WRAP_UP_EXTRA = 50
export const MIN_FONT_SIZE = 0.8
export const MAX_FONT_SIZE = 2

const SUBJECT_TYPES: SubjectType[] = ['radical', 'kanji', 'vocabulary']

export function settingsPath(): string {
  const base = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config')
  return join(base, 'tsurukame', 'settings.json')
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return fallback
  }
  return Math.min(max, Math.max(min, numeric))
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Coerces arbitrary JSON into valid settings, filling in defaults. */
export function normalizeSettings(raw: unknown): AppSettings {
  const source = (raw ?? {}) as Partial<Record<keyof AppSettings, unknown>>
  const lessonOrder = Array.isArray(source.lessonOrder)
    ? SUBJECT_TYPES.filter((type) => (source.lessonOrder as unknown[]).includes(type))
    : []

  return {
    showKanaOnlyVocab: bool(source.showKanaOnlyVocab, DEFAULT_SETTINGS.showKanaOnlyVocab),
    prioritizeCurrentLevel: bool(
      source.prioritizeCurrentLevel,
      DEFAULT_SETTINGS.prioritizeCurrentLevel,
    ),
    lessonOrder:
      lessonOrder.length === SUBJECT_TYPES.length ? lessonOrder : DEFAULT_SETTINGS.lessonOrder,
    groupMeaningReading: bool(source.groupMeaningReading, DEFAULT_SETTINGS.groupMeaningReading),
    reviewBatchSize: Math.trunc(
      clamp(
        source.reviewBatchSize,
        MIN_REVIEW_BATCH,
        MAX_REVIEW_BATCH,
        DEFAULT_SETTINGS.reviewBatchSize,
      ),
    ),
    meaningFirst: bool(source.meaningFirst, DEFAULT_SETTINGS.meaningFirst),
    lessonBatchSize: Math.trunc(
      clamp(
        source.lessonBatchSize,
        MIN_LESSON_BATCH,
        MAX_LESSON_BATCH,
        DEFAULT_SETTINGS.lessonBatchSize,
      ),
    ),
    reviewItemsLimitEnabled: bool(
      source.reviewItemsLimitEnabled,
      DEFAULT_SETTINGS.reviewItemsLimitEnabled,
    ),
    reviewItemsLimit: Math.trunc(
      clamp(
        source.reviewItemsLimit,
        MIN_ITEMS_LIMIT,
        MAX_ITEMS_LIMIT,
        DEFAULT_SETTINGS.reviewItemsLimit,
      ),
    ),
    exactMatch: bool(source.exactMatch, DEFAULT_SETTINGS.exactMatch),
    showReviewAccuracy: bool(source.showReviewAccuracy, DEFAULT_SETTINGS.showReviewAccuracy),
    playAudioAutomatically: bool(
      source.playAudioAutomatically,
      DEFAULT_SETTINGS.playAudioAutomatically,
    ),
    blurContextSentences: bool(source.blurContextSentences, DEFAULT_SETTINGS.blurContextSentences),
    fontSize: clamp(source.fontSize, MIN_FONT_SIZE, MAX_FONT_SIZE, DEFAULT_SETTINGS.fontSize),
    reviewOrder: source.reviewOrder === 'level' ? 'level' : 'random',
    wrapUpExtraItems: Math.trunc(
      clamp(
        source.wrapUpExtraItems,
        MIN_WRAP_UP_EXTRA,
        MAX_WRAP_UP_EXTRA,
        DEFAULT_SETTINGS.wrapUpExtraItems,
      ),
    ),
    maziiIntegration: bool(source.maziiIntegration, DEFAULT_SETTINGS.maziiIntegration),
    uiLocale: source.uiLocale === 'en' ? 'en' : 'vi',
  }
}

export function loadSettings(path: string = settingsPath()): AppSettings {
  try {
    return normalizeSettings(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings, path: string = settingsPath()): AppSettings {
  const normalized = normalizeSettings(settings)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(normalized, null, 2) + '\n', 'utf8')
  return normalized
}
