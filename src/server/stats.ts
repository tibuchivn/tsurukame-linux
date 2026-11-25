// Statistics screen data: SRS distribution, review forecast and level-up projection.
// The 90% rule comes from WaniKani's level-up condition (90% of the current level's
// kanji at Guru or above); the forecast buckets mirror the iOS "future reviews" chart.
import { SrsStage, stageCategory, stageName, type SrsStageCategory } from '../srs/srsStage.js'
import type { QueueAssignment } from '../srs/reviewItem.js'

/** WaniKani levels up once this share of the level's kanji has reached Guru. */
export const LEVEL_UP_RATIO = 0.9

export interface ForecastBucket {
  /** Bucket start, epoch seconds (inclusive). */
  start: number
  /** Bucket end, epoch seconds (exclusive). */
  end: number
  count: number
}

export interface StageCount {
  stage: number
  name: string
  category: SrsStageCategory
  count: number
}

export interface LevelForecast {
  level: number
  totalKanji: number
  passedKanji: number
  requiredKanji: number
  remainingKanji: number
  /** passedKanji / requiredKanji, clamped to 0..1. */
  progress: number
  /** When the last needed kanji is expected to reach Guru, if computable. */
  projectedAt?: number
  readyToLevelUp: boolean
}

export interface Stats {
  level: number
  stageCounts: StageCount[]
  categoryCounts: Record<SrsStageCategory, number>
  reviewsAvailable: number
  lessonsAvailable: number
  burnedCount: number
  hourly: ForecastBucket[]
  daily: ForecastBucket[]
  levelForecast: LevelForecast
  generatedAt: number
}

export interface StatsInput {
  level: number
  assignments: QueueAssignment[]
  now: number
  reviewsAvailable?: number
  lessonsAvailable?: number
  /** Hours of hourly forecast (default 24). */
  hours?: number
  /** Days of daily forecast (default 7). */
  days?: number
  /** Seconds east of UTC, used for day boundaries (default 0 = UTC). */
  utcOffsetSeconds?: number
}

function bucketize(
  times: number[],
  now: number,
  count: number,
  size: number,
  origin: number,
): ForecastBucket[] {
  const buckets: ForecastBucket[] = []
  for (let index = 0; index < count; index += 1) {
    const start = origin + index * size
    buckets.push({ start, end: start + size, count: 0 })
  }

  for (const time of times) {
    // Everything already due (or due inside the first bucket) lands in bucket 0.
    const target = Math.max(origin, time)
    const index = Math.floor((target - origin) / size)
    if (index < 0 || index >= buckets.length) {
      continue
    }
    buckets[index]!.count += 1
  }

  void now
  return buckets
}

/** Forecast of upcoming review counts, hourly and daily. */
export function reviewForecast(
  assignments: QueueAssignment[],
  now: number,
  options: { hours?: number; days?: number; utcOffsetSeconds?: number } = {},
): { hourly: ForecastBucket[]; daily: ForecastBucket[] } {
  const times = assignments
    .filter(
      (assignment) =>
        assignment.availableAt !== undefined &&
        assignment.srsStageNumber !== undefined &&
        assignment.srsStageNumber !== SrsStage.unlocking,
    )
    .map((assignment) => assignment.availableAt as number)

  const hourStart = Math.floor(now / 3600) * 3600
  const hourly = bucketize(times, now, options.hours ?? 24, 3600, hourStart)

  const offset = options.utcOffsetSeconds ?? 0
  const localNow = now + offset
  const dayStartLocal = Math.floor(localNow / 86_400) * 86_400
  const dayStart = dayStartLocal - offset
  const daily = bucketize(times, now, options.days ?? 7, 86_400, dayStart)

  return { hourly, daily }
}

/** Level-up projection from the current level's kanji assignments. */
export function levelForecast(
  assignments: QueueAssignment[],
  level: number,
): LevelForecast {
  const kanji = assignments.filter(
    (assignment) => assignment.subjectType === 'kanji' && assignment.level === level,
  )
  const total = kanji.length
  const passed = kanji.filter(
    (assignment) => (assignment.srsStageNumber ?? 0) >= SrsStage.guru1,
  ).length
  const required = Math.ceil(total * LEVEL_UP_RATIO)

  const pending = kanji
    .filter((assignment) => (assignment.srsStageNumber ?? 0) < SrsStage.guru1)
    .sort((left, right) => (left.availableAt ?? Infinity) - (right.availableAt ?? Infinity))

  const stillNeeded = Math.max(0, required - passed)
  const projectedAt =
    stillNeeded === 0 ? undefined : (pending[stillNeeded - 1]?.availableAt ?? undefined)

  return {
    level,
    totalKanji: total,
    passedKanji: passed,
    requiredKanji: required,
    remainingKanji: stillNeeded,
    progress: required === 0 ? 0 : Math.min(1, passed / required),
    projectedAt,
    readyToLevelUp: required > 0 && passed >= required,
  }
}

export function buildStats(input: StatsInput): Stats {
  const counts = new Map<number, number>()
  for (const assignment of input.assignments) {
    const stage = assignment.srsStageNumber
    if (stage === undefined) {
      continue
    }
    counts.set(stage, (counts.get(stage) ?? 0) + 1)
  }

  const stageCounts: StageCount[] = [...counts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([stage, count]) => ({
      stage,
      name: stageName(stage as SrsStage),
      category: stageCategory(stage as SrsStage),
      count,
    }))

  const categoryCounts: Record<SrsStageCategory, number> = {
    apprentice: 0,
    guru: 0,
    master: 0,
    enlightened: 0,
    burned: 0,
  }
  for (const entry of stageCounts) {
    categoryCounts[entry.category] += entry.count
  }

  const { hourly, daily } = reviewForecast(input.assignments, input.now, {
    hours: input.hours,
    days: input.days,
    utcOffsetSeconds: input.utcOffsetSeconds,
  })

  return {
    level: input.level,
    stageCounts,
    categoryCounts,
    reviewsAvailable: input.reviewsAvailable ?? 0,
    lessonsAvailable: input.lessonsAvailable ?? 0,
    burnedCount: counts.get(SrsStage.burned) ?? 0,
    hourly,
    daily,
    levelForecast: levelForecast(input.assignments, input.level),
    generatedAt: input.now,
  }
}
