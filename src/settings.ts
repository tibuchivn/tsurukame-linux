// App settings. The iOS app keeps these in UserDefaults (Settings.swift, 36 keys);
// this port stores the ones that change behaviour today in a JSON file under
// $XDG_CONFIG_HOME/tsurukame/settings.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

import type { SubjectType } from './srs/reviewItem.js'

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
}

export const DEFAULT_SETTINGS: AppSettings = {
  showKanaOnlyVocab: true,
  prioritizeCurrentLevel: false,
  lessonOrder: ['radical', 'kanji', 'vocabulary'],
  groupMeaningReading: true,
  reviewBatchSize: 5,
}

export const MIN_REVIEW_BATCH = 1
export const MAX_REVIEW_BATCH = 10

const SUBJECT_TYPES: SubjectType[] = ['radical', 'kanji', 'vocabulary']

export function settingsPath(): string {
  const base = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config')
  return join(base, 'tsurukame', 'settings.json')
}

/** Coerces arbitrary JSON into valid settings, filling in defaults. */
export function normalizeSettings(raw: unknown): AppSettings {
  const source = (raw ?? {}) as Partial<Record<keyof AppSettings, unknown>>
  const lessonOrder = Array.isArray(source.lessonOrder)
    ? SUBJECT_TYPES.filter((type) => (source.lessonOrder as unknown[]).includes(type))
    : []

  const batch = Number(source.reviewBatchSize)

  return {
    showKanaOnlyVocab:
      typeof source.showKanaOnlyVocab === 'boolean'
        ? source.showKanaOnlyVocab
        : DEFAULT_SETTINGS.showKanaOnlyVocab,
    prioritizeCurrentLevel:
      typeof source.prioritizeCurrentLevel === 'boolean'
        ? source.prioritizeCurrentLevel
        : DEFAULT_SETTINGS.prioritizeCurrentLevel,
    lessonOrder:
      lessonOrder.length === SUBJECT_TYPES.length ? lessonOrder : DEFAULT_SETTINGS.lessonOrder,
    groupMeaningReading:
      typeof source.groupMeaningReading === 'boolean'
        ? source.groupMeaningReading
        : DEFAULT_SETTINGS.groupMeaningReading,
    reviewBatchSize: Number.isFinite(batch)
      ? Math.min(MAX_REVIEW_BATCH, Math.max(MIN_REVIEW_BATCH, Math.trunc(batch)))
      : DEFAULT_SETTINGS.reviewBatchSize,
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
