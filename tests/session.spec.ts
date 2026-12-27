// Session-level tests: the demo fixtures run through parse → queue rules → dashboard.
import { describe, expect, it } from 'vitest'

import { buildForecast, Session } from '../src/server/session.js'

describe('Session with demo data', () => {
  async function loggedIn(): Promise<Session> {
    const session = new Session({ demo: true })
    await session.login('demo')
    return session
  }

  it('summarises the dashboard from the queue rules', async () => {
    const dashboard = (await loggedIn()).dashboard()

    expect(dashboard.username).toBe('demo')
    expect(dashboard.level).toBe(12)
    // 5 assignments are review-stage with a past available_at (the burned one included,
    // matching the original readyForReview rule).
    expect(dashboard.reviewsAvailable).toBe(5)
    expect(dashboard.lessonsAvailable).toBe(1)
    expect(dashboard.burnedCount).toBe(1)
    // The due queue (the dashboard no longer lists it; the queue API still does).
    expect((await loggedIn()).queue('reviews').map((entry) => entry.japanese)).toEqual([
      '日',
      '山',
      '食べる',
      'ページ',
      'お茶',
    ])
  })

  it('reports stage counts for every unlocked assignment', async () => {
    const counts = (await loggedIn()).dashboard().stageCounts
    expect(counts.map((row) => `${row.name}:${row.count}`)).toEqual([
      'Lesson:1',
      'Apprentice I:1',
      'Apprentice III:1',
      'Apprentice IV:1',
      'Guru I:1',
      'Master:1',
      'Burned:1',
    ])
  })

  it('forecasts the upcoming reviews per hour with a running total', async () => {
    const dashboard = (await loggedIn()).dashboard()
    // Demo data has one review five days out; the 5 already due are the base total.
    expect(dashboard.forecast).toHaveLength(1)
    expect(dashboard.forecast[0]).toMatchObject({ count: 1, total: 6 })
  })

  it('groups forecast entries by local hour and caps the list', () => {
    const hour = 3_600
    // Start on a local hour boundary so the buckets are predictable.
    const start = Math.floor(Date.now() / 3_600_000) * hour
    const at = (seconds: number): number => start + seconds
    const forecast = buildForecast(
      [
        { availableAt: at(60) },
        { availableAt: at(120) },
        { availableAt: at(hour + 30) },
        { availableAt: at(2 * hour) },
        { availableAt: at(3 * hour) },
        { availableAt: at(4 * hour) },
        { availableAt: at(5 * hour) },
        { availableAt: undefined },
      ],
      10,
    )
    // Six hourly buckets (two items in the first one), all kept: the default is ten hours.
    expect(forecast).toHaveLength(6)
    // Buckets are whole local hours, oldest first; `at` is the start of the hour.
    expect(new Date(forecast[0]!.at * 1000).getMinutes()).toBe(0)
    expect(forecast[0]).toMatchObject({ count: 2, total: 12 })
    expect(forecast.map((row) => row.total)).toEqual([12, 13, 14, 15, 16, 17])
    expect(forecast.reduce((sum, row) => sum + row.count, 0)).toBe(7)
    // An explicit limit still caps the list.
    expect(buildForecast([{ availableAt: at(60) }, { availableAt: at(hour) }], 0, 1)).toHaveLength(1)
  })

  it('exposes the lesson queue ordered by level then type then id', async () => {
    const lessons = (await loggedIn()).queue('lessons')
    expect(lessons).toHaveLength(1)
    expect(lessons[0]).toMatchObject({ subjectId: 2460, stageName: 'Lesson', type: 'kanji' })
  })

  it('returns review entries with the primary meaning and reading', async () => {
    const reviews = (await loggedIn()).queue('reviews')
    const sun = reviews.find((entry) => entry.subjectId === 440)
    expect(sun).toMatchObject({
      japanese: '日',
      primaryMeaning: 'Sun',
      primaryReading: 'にち',
      stageName: 'Master',
      type: 'kanji',
      level: 1,
    })
  })

  it('refuses dashboard access before login', () => {
    const session = new Session({ demo: true })
    expect(session.isLoggedIn).toBe(false)
    expect(() => session.dashboard()).toThrow(/not logged in/)
  })
})
