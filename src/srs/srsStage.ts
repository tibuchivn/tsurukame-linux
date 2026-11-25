// Port of the SRSStage enum in
// ios/WaniKaniAPI/Sources/WaniKaniAPI/ProtobufExtensions.swift (Apache-2.0, David Sansome).
// Stage numbers are the WaniKani API `srs_stage` values.

export const SrsStage = {
  unlocking: 0,
  apprentice1: 1,
  apprentice2: 2,
  apprentice3: 3,
  apprentice4: 4,
  guru1: 5,
  guru2: 6,
  master: 7,
  enlightened: 8,
  burned: 9,
} as const

export type SrsStage = (typeof SrsStage)[keyof typeof SrsStage]

export type SrsStageCategory = 'apprentice' | 'guru' | 'master' | 'enlightened' | 'burned'

const STAGE_NAMES: Record<SrsStage, string> = {
  [SrsStage.unlocking]: 'Lesson',
  [SrsStage.apprentice1]: 'Apprentice I',
  [SrsStage.apprentice2]: 'Apprentice II',
  [SrsStage.apprentice3]: 'Apprentice III',
  [SrsStage.apprentice4]: 'Apprentice IV',
  [SrsStage.guru1]: 'Guru I',
  [SrsStage.guru2]: 'Guru II',
  [SrsStage.master]: 'Master',
  [SrsStage.enlightened]: 'Enlightened',
  [SrsStage.burned]: 'Burned',
}

export function stageName(stage: SrsStage): string {
  return STAGE_NAMES[stage]
}

export function stageCategory(stage: SrsStage): SrsStageCategory {
  if (stage <= SrsStage.apprentice4) {
    return 'apprentice'
  }
  if (stage <= SrsStage.guru2) {
    return 'guru'
  }
  if (stage === SrsStage.master) {
    return 'master'
  }
  if (stage === SrsStage.enlightened) {
    return 'enlightened'
  }
  return 'burned'
}

/** `advanced(by:)` clamps to Apprentice I..Burned. */
export function advanceStage(stage: SrsStage, by: number): SrsStage {
  const value = Math.min(SrsStage.burned, Math.max(SrsStage.apprentice1, stage + by))
  return value as SrsStage
}

export function nextStage(stage: SrsStage): SrsStage {
  return advanceStage(stage, 1)
}

export function previousStage(stage: SrsStage): SrsStage {
  return advanceStage(stage, -1)
}

/**
 * Review interval in seconds for the stage a subject is *about to leave*,
 * from https://docs.api.wanikani.com/20170710/#spaced-repetition-systems.
 * Levels 1-2 are accelerated (`subject.isAccelerated`).
 */
export function stageDuration(stage: SrsStage, subjectLevel: number): number {
  const accelerated = subjectLevel <= 2
  switch (stage) {
    case SrsStage.apprentice1:
      return accelerated ? 7_200 : 14_400
    case SrsStage.apprentice2:
      return accelerated ? 14_400 : 28_800
    case SrsStage.apprentice3:
      return accelerated ? 28_800 : 82_800
    case SrsStage.apprentice4:
      return accelerated ? 82_800 : 169_200
    case SrsStage.guru1:
      return 601_200
    case SrsStage.guru2:
      return 1_206_000
    case SrsStage.master:
      return 2_588_400
    case SrsStage.enlightened:
      return 10_364_400
    case SrsStage.unlocking:
    case SrsStage.burned:
      return 0
  }
}

/** Seconds from this stage until Guru I, summing the apprentice intervals. */
export function minimumTimeUntilGuru(stage: SrsStage, subjectLevel: number): number {
  let time = 0
  let current = stage
  while (stageCategory(current) === 'apprentice') {
    time += stageDuration(current, subjectLevel)
    current = nextStage(current)
  }
  return time
}

/** Longest interval the SRS can produce (used for upcoming-review charts). */
export const MAX_STAGE_DURATION_SECONDS = 10_364_400
