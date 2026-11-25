// Statistics screen: SRS distribution, review forecast and level-up projection.
import { describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'
import { LEVEL_UP_RATIO, buildStats, levelForecast, reviewForecast } from '../src/server/stats.js'
import type { QueueAssignment } from '../src/srs/reviewItem.js'
import { SrsStage } from '../src/srs/srsStage.js'

const NOW = Date.UTC(2026, 10, 25, 12, 0, 0) / 1000

function assignment(overrides: Partial<QueueAssignment> = {}): QueueAssignment {
  return {
    id: overrides.id ?? 1,
    subjectId: overrides.subjectId ?? 1,
    subjectType: overrides.subjectType ?? 'kanji',
    srsStageNumber: overrides.srsStageNumber ?? SrsStage.apprentice1,
    availableAt: overrides.availableAt,
    level: overrides.level ?? 5,
    isKanaOnlyVocab: overrides.isKanaOnlyVocab ?? false,
    ...overrides,
  }
}

describe('reviewForecast', () => {
  it('puts overdue and soon-due items in the first hour, and ignores lessons/burned', () => {
    const assignments = [
      assignment({ id: 1, availableAt: NOW - 3_600 }),
      assignment({ id: 2, availableAt: NOW + 60 }),
      assignment({ id: 3, availableAt: NOW + 2 * 3600 + 10 }),
      // Lesson-stage items have no schedule and must not appear.
      assignment({ id: 4, srsStageNumber: SrsStage.unlocking }),
    ]

    const { hourly } = reviewForecast(assignments, NOW, { utcOffsetSeconds: 0 })
    expect(hourly).toHaveLength(24)
    expect(hourly[0]?.count).toBe(2)
    expect(hourly[2]?.count).toBe(1)
    expect(hourly.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(3)
  })

  it('splits the daily view on local midnight and stops at seven days', () => {
    const assignments = [
      assignment({ id: 1, availableAt: NOW + 3600 }),
      assignment({ id: 2, availableAt: NOW + 26 * 3600 }),
      assignment({ id: 3, availableAt: NOW + 9 * 24 * 3600 }),
    ]

    const { daily } = reviewForecast(assignments, NOW, { utcOffsetSeconds: 0 })
    expect(daily).toHaveLength(7)
    expect(daily[0]?.count).toBe(1)
    expect(daily[1]?.count).toBe(1)
    // Day 9 is outside the window.
    expect(daily.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(2)
  })

  it('shifts day boundaries by the supplied UTC offset', () => {
    // 20:00 UTC is already the next day in UTC+7.
    const lateNow = Date.UTC(2026, 10, 25, 20, 0, 0) / 1000
    const assignments = [assignment({ id: 1, availableAt: lateNow + 3600 })]

    const utc = reviewForecast(assignments, lateNow, { utcOffsetSeconds: 0 })
    const bangkok = reviewForecast(assignments, lateNow, { utcOffsetSeconds: 7 * 3600 })

    expect(utc.daily[0]?.count).toBe(1)
    expect(bangkok.daily[0]?.count).toBe(1)
    expect(bangkok.daily[1]?.count).toBe(0)
    // The local day boundary really moved: the same instant is in a later local day.
    expect(bangkok.daily[0]?.start).toBe(Date.UTC(2026, 10, 25, 17, 0, 0) / 1000)
  })
})

describe('levelForecast', () => {
  it('needs 90% of the level kanji at Guru and points at the last one needed', () => {
    expect(LEVEL_UP_RATIO).toBe(0.9)

    const kanji = Array.from({ length: 10 }, (_, index) =>
      assignment({
        id: index + 1,
        subjectId: 5000 + index,
        level: 5,
        srsStageNumber: index < 6 ? SrsStage.guru1 : SrsStage.apprentice3,
        availableAt: NOW + (index - 5) * 3600,
      }),
    )
    // A vocabulary item of the same level must not count towards the level-up.
    kanji.push(assignment({ id: 99, subjectId: 6000, subjectType: 'vocabulary', level: 5 }))

    const forecast = levelForecast(kanji, 5)
    expect(forecast.totalKanji).toBe(10)
    expect(forecast.passedKanji).toBe(6)
    expect(forecast.requiredKanji).toBe(9)
    expect(forecast.remainingKanji).toBe(3)
    expect(forecast.readyToLevelUp).toBe(false)
    // The 3rd pending kanji (index 2 among pending = overall index 8) decides the date.
    expect(forecast.projectedAt).toBe(NOW + 3 * 3600)
    expect(forecast.progress).toBeCloseTo(6 / 9)
  })

  it('reports readiness once the requirement is met', () => {
    const kanji = Array.from({ length: 10 }, (_, index) =>
      assignment({
        id: index + 1,
        subjectId: 5000 + index,
        level: 5,
        srsStageNumber: index < 9 ? SrsStage.guru2 : SrsStage.apprentice1,
      }),
    )

    const forecast = levelForecast(kanji, 5)
    expect(forecast.readyToLevelUp).toBe(true)
    expect(forecast.projectedAt).toBeUndefined()
    expect(forecast.progress).toBe(1)
  })

  it('survives a level with no cached kanji', () => {
    const forecast = levelForecast([], 12)
    expect(forecast).toMatchObject({ totalKanji: 0, requiredKanji: 0, readyToLevelUp: false })
    expect(forecast.projectedAt).toBeUndefined()
  })
})

describe('buildStats', () => {
  it('counts stages by category and passes availability through', () => {
    const stats = buildStats({
      level: 5,
      now: NOW,
      reviewsAvailable: 4,
      lessonsAvailable: 2,
      assignments: [
        assignment({ id: 1, srsStageNumber: SrsStage.apprentice1 }),
        assignment({ id: 2, srsStageNumber: SrsStage.guru1 }),
        assignment({ id: 3, srsStageNumber: SrsStage.burned }),
        assignment({ id: 4, srsStageNumber: SrsStage.unlocking }),
      ],
    })

    expect(stats.reviewsAvailable).toBe(4)
    expect(stats.lessonsAvailable).toBe(2)
    expect(stats.burnedCount).toBe(1)
    // `stageCategory` puts Lesson (stage 0) in the apprentice bucket, same as iOS.
    expect(stats.categoryCounts).toMatchObject({ apprentice: 2, guru: 1, burned: 1 })
    expect(stats.stageCounts.map((entry) => entry.name)).toEqual([
      'Lesson',
      'Apprentice I',
      'Guru I',
      'Burned',
    ])
    expect(stats.hourly).toHaveLength(24)
    expect(stats.daily).toHaveLength(7)
  })

  it('is exposed by the session for the demo account', async () => {
    const session = new Session({ demo: true })
    await session.login('demo')

    const stats = session.stats()
    expect(stats.level).toBe(12)
    expect(stats.reviewsAvailable).toBeGreaterThan(0)
    expect(stats.burnedCount).toBe(1)
    expect(stats.stageCounts.length).toBeGreaterThan(0)
    expect(stats.levelForecast.level).toBe(12)
    expect(stats.hourly.reduce((sum, bucket) => sum + bucket.count, 0)).toBeGreaterThan(0)
  })
})
