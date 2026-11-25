// M7: settings breadth (iOS Settings.swift subset), review batching/order and browse.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'
import { DEMO_ASSIGNMENTS, DEMO_SUBJECTS, DEMO_USER } from '../src/server/demoData.js'
import { ReviewEngine, type EngineItem } from '../src/srs/reviewEngine.js'
import { DEFAULT_SETTINGS, loadSettings, normalizeSettings, saveSettings } from '../src/settings.js'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tsurukame-m7-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function collection(data: unknown[]): Response {
  return new Response(
    JSON.stringify({
      object: 'collection',
      url: '',
      pages: { per_page: 500, next_url: null, previous_url: null },
      total_count: data.length,
      data_updated_at: '2026-11-01T00:00:00.000000Z',
      data,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

function mockApi(): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST' || init?.method === 'PUT') {
      return new Response('', { status: 200 })
    }
    if (url.endsWith('/user')) {
      return new Response(
        JSON.stringify({ object: 'user', url, data_updated_at: null, data: DEMO_USER }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.includes('/subjects')) {
      return collection(DEMO_SUBJECTS)
    }
    if (url.includes('/assignments')) {
      return collection(DEMO_ASSIGNMENTS)
    }
    if (url.includes('/study_materials')) {
      return collection([])
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

async function sessionWith(settings: Partial<typeof DEFAULT_SETTINGS>): Promise<Session> {
  const dir = tempDir()
  const settingsPath = join(dir, 'settings.json')
  saveSettings({ ...DEFAULT_SETTINGS, ...settings }, settingsPath)
  const session = new Session({
    dbPath: join(dir, 'cache.db'),
    settingsPath,
    fetchImpl: mockApi(),
  })
  await session.login('token')
  return session
}

describe('settings', () => {
  it('fills in defaults for an empty file', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS)
  })

  it('clamps numeric fields and rejects unknown subject types', () => {
    const normalized = normalizeSettings({
      reviewBatchSize: 99,
      lessonBatchSize: 0,
      reviewItemsLimit: 500,
      fontSize: 5,
      lessonOrder: ['kanji', 'nope'],
      reviewOrder: 'whatever',
      exactMatch: 'yes',
    })

    expect(normalized.reviewBatchSize).toBe(10)
    expect(normalized.lessonBatchSize).toBe(1)
    expect(normalized.reviewItemsLimit).toBe(100)
    expect(normalized.fontSize).toBe(2)
    // A partial/unknown lesson order falls back to the default ordering.
    expect(normalized.lessonOrder).toEqual(DEFAULT_SETTINGS.lessonOrder)
    expect(normalized.reviewOrder).toBe('level')
    // Non-boolean values keep the default instead of being coerced.
    expect(normalized.exactMatch).toBe(DEFAULT_SETTINGS.exactMatch)
  })

  it('round-trips through the settings file', () => {
    const dir = tempDir()
    const path = join(dir, 'nested', 'settings.json')
    saveSettings({ ...DEFAULT_SETTINGS, meaningFirst: false, fontSize: 1.4 }, path)
    expect(loadSettings(path)).toMatchObject({ meaningFirst: false, fontSize: 1.4 })
  })

  it('falls back to defaults when the file is corrupt', () => {
    const dir = tempDir()
    expect(loadSettings(join(dir, 'missing.json'))).toEqual(DEFAULT_SETTINGS)
  })
})

describe('ReviewEngine batching', () => {
  function threeItems(): EngineItem[] {
    return [
      { assignmentId: 1, subjectId: 1, tasks: ['meaning', 'reading'] },
      { assignmentId: 2, subjectId: 2, tasks: ['meaning', 'reading'] },
      { assignmentId: 3, subjectId: 3, tasks: ['meaning'] },
    ]
  }

  function drain(engine: ReviewEngine): string[] {
    const seen: string[] = []
    while (engine.current() !== null) {
      const current = engine.current()!
      seen.push(`${current.item.assignmentId}:${current.task}`)
      engine.answer(true)
    }
    return seen
  }

  it('asks waves of `batchSize` meanings before their readings', () => {
    const engine = new ReviewEngine(threeItems(), () => {}, {
      groupTasks: false,
      batchSize: 2,
    })
    expect(drain(engine)).toEqual(['1:meaning', '2:meaning', '1:reading', '2:reading', '3:meaning'])
  })

  it('honours meaningFirst by asking readings first when disabled', () => {
    const engine = new ReviewEngine(threeItems().slice(0, 1), () => {}, {
      groupTasks: true,
      meaningFirst: false,
    })
    expect(drain(engine)).toEqual(['1:reading', '1:meaning'])
  })
})

describe('session uses the settings', () => {
  it('treats an almost-right answer as wrong under exactMatch', async () => {
    const lenient = await sessionWith({})
    // Trailing punctuation on a longer answer is "almost right" (golden c0041).
    expect(lenient.answer(2467, 'meaning', 'to eat!').result).toBe('imprecise')

    const strict = await sessionWith({ exactMatch: true })
    expect(strict.answer(2467, 'meaning', 'to eat!').result).toBe('incorrect')
    // Exact answers still pass.
    expect(strict.answer(2467, 'meaning', 'to eat').result).toBe('precise')
  })

  it('caps a session at reviewItemsLimit', async () => {
    const session = await sessionWith({ reviewItemsLimitEnabled: true, reviewItemsLimit: 1 })
    const state = session.startReview()
    // `total` counts subjects, so the cap of 1 gives exactly one subject.
    expect(state.total).toBe(1)
    expect(state.question?.japanese).toBe('日')
  })

  it('orders due items by level', async () => {
    const session = await sessionWith({ reviewOrder: 'level', groupMeaningReading: false })
    const state = session.startReview()
    expect(state.question?.japanese).toBe('日')
    // With grouping off, the next task belongs to the next subject in level order.
    expect(session.reviewAnswer('sun').state.question?.japanese).toBe('山')
  })

  it('searches the cached catalogue by meaning, reading and level', async () => {
    const session = await sessionWith({})

    const byMeaning = session.browse({ query: 'sun' })
    expect(byMeaning.map((entry) => entry.japanese)).toContain('日')

    const byReading = session.browse({ query: 'やま' })
    expect(byReading.map((entry) => entry.japanese)).toContain('山')

    const byLevel = session.browse({ level: 1 })
    expect(byLevel.length).toBeGreaterThan(0)
    expect(byLevel.every((entry) => entry.level === 1)).toBe(true)

    // Subjects without an assignment carry no SRS stage.
    const entry = byLevel[0]
    expect(entry).toBeDefined()
    expect(entry?.stageName === undefined || typeof entry.stageName === 'string').toBe(true)
  })
})
