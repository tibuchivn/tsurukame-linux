// Sync progress reporting: the first login downloads thousands of subjects, and the UI
// polls /api/state to show how far along it is instead of freezing on "Checking…".
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'
import { DEMO_ASSIGNMENTS, DEMO_SUBJECTS, DEMO_USER } from '../src/server/demoData.js'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tsurukame-progress-'))
  dirs.push(dir)
  return dir
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function page<T>(data: T[], nextUrl: string | null, total: number): Response {
  return new Response(
    JSON.stringify({
      object: 'collection',
      url: '',
      pages: { per_page: 2, next_url: nextUrl, previous_url: null },
      total_count: total,
      data_updated_at: '2026-11-01T00:00:00.000000Z',
      data,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

/** Two slow subject pages so there is a window in which progress is observable. */
function slowApi(): typeof fetch {
  const subjects = DEMO_SUBJECTS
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
      await delay(25)
      if (url.includes('page=2')) {
        return page(subjects.slice(1), null, subjects.length)
      }
      return page(subjects.slice(0, 1), 'http://localhost/subjects?page=2', subjects.length)
    }
    if (url.includes('/assignments')) {
      await delay(10)
      return page(DEMO_ASSIGNMENTS, null, DEMO_ASSIGNMENTS.length)
    }
    if (url.includes('/study_materials')) {
      return page([], null, 0)
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

describe('sync progress', () => {
  it('reports pages while downloading and clears when finished', async () => {
    const dir = tempDir()
    const session = new Session({
      dbPath: join(dir, 'cache.db'),
      settingsPath: join(dir, 'settings.json'),
      fetchImpl: slowApi(),
    })
    // Poll while the login's first sync is running — that is the frozen-screen window
    // the UI now reports on.
    const syncing = session.login('token')

    const seen: Array<{ phase: string; total: number; done: number }> = []
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const progress = session.syncProgress()
      if (progress.active) {
        seen.push({ phase: progress.phase, total: progress.total, done: progress.done })
      }
      await delay(5)
    }

    await syncing

    expect(seen.length).toBeGreaterThan(0)
    const subjectPhases = seen.filter((entry) => entry.phase === 'subjects')
    expect(subjectPhases.length).toBeGreaterThan(0)
    // The total comes from the API's total_count, not from a guess.
    expect(subjectPhases.some((entry) => entry.total === DEMO_SUBJECTS.length)).toBe(true)
    expect(subjectPhases.some((entry) => entry.done > 0)).toBe(true)
    expect(session.syncProgress()).toMatchObject({ active: false, phase: 'idle' })
  })

  it('clears the flag even when the sync throws', async () => {
    const dir = tempDir()
    let fail = false
    const api = slowApi()
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      if (fail && String(input).includes('/subjects')) {
        throw new TypeError('network down')
      }
      return api(input as string, init)
    }) as typeof fetch

    const session = new Session({
      dbPath: join(dir, 'cache.db'),
      settingsPath: join(dir, 'settings.json'),
      fetchImpl,
    })
    await session.login('token')

    fail = true
    await expect(session.sync()).rejects.toThrow()
    expect(session.syncProgress()).toMatchObject({ active: false, phase: 'idle' })
  })
})
