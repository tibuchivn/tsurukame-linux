// M5: persistent catalogue, offline start, queued writes and settings.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { CatalogStore } from '../src/db/catalog.js'
import { listPendingProgress } from '../src/db/pendingProgress.js'
import { Session } from '../src/server/session.js'
import {
  DEMO_ASSIGNMENTS,
  DEMO_SUBJECTS,
  DEMO_USER,
} from '../src/server/demoData.js'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSettings,
  saveSettings,
} from '../src/settings.js'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tsurukame-test-'))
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

interface MockApi {
  fetchImpl: typeof fetch
  reviewsSent: number[]
  lessonStarts: number[]
}

/** Serves the WaniKani endpoints from the demo fixtures. */
function mockApi(options: { failWrites?: boolean } = {}): MockApi {
  const reviewsSent: number[] = []
  const lessonStarts: number[] = []

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (options.failWrites === true && (init?.method === 'POST' || init?.method === 'PUT')) {
      throw new TypeError('network down')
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
    if (url.includes('/assignments/')) {
      lessonStarts.push(Number(url.split('/assignments/')[1]?.split('/')[0]))
      return new Response('', { status: 200 })
    }
    if (url.includes('/assignments')) {
      return collection(DEMO_ASSIGNMENTS)
    }
    if (url.includes('/study_materials')) {
      return collection([])
    }
    if (url.endsWith('/reviews')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { review?: { assignment_id?: number } }
      reviewsSent.push(body.review?.assignment_id ?? -1)
      return new Response('', { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch

  return { fetchImpl, reviewsSent, lessonStarts }
}

function failingFetch(): typeof fetch {
  return (async () => {
    throw new TypeError('offline')
  }) as unknown as typeof fetch
}

describe('settings', () => {
  it('fills defaults and clamps the batch size', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings({ reviewBatchSize: 99 }).reviewBatchSize).toBe(10)
    expect(normalizeSettings({ reviewBatchSize: 0 }).reviewBatchSize).toBe(1)
    expect(normalizeSettings({ lessonOrder: ['vocabulary'] }).lessonOrder).toEqual(
      DEFAULT_SETTINGS.lessonOrder,
    )
  })

  it('round-trips through the settings file', () => {
    const path = join(tempDir(), 'settings.json')
    const saved = saveSettings({ ...DEFAULT_SETTINGS, showKanaOnlyVocab: false }, path)
    expect(saved.showKanaOnlyVocab).toBe(false)
    expect(loadSettings(path)).toEqual(saved)
  })

  it('falls back to defaults when the file is missing or corrupt', () => {
    expect(loadSettings(join(tempDir(), 'nope.json'))).toEqual(DEFAULT_SETTINGS)
  })
})

describe('catalog store', () => {
  it('persists subjects, assignments, user and sync markers', () => {
    const dbPath = join(tempDir(), 'cache.db')
    const store = new CatalogStore(dbPath)
    store.saveSubjects(DEMO_SUBJECTS.map((resource) => ({
      id: resource.id,
      objectType: resource.object,
      level: resource.data.level,
      slug: resource.data.slug,
      documentUrl: '',
      japanese: resource.data.characters ?? '',
      hasKanji: resource.object === 'kanji',
      hasVocabulary: resource.object === 'vocabulary' || resource.object === 'kana_vocabulary',
      componentSubjectIds: resource.data.component_subject_ids ?? [],
      amalgamationSubjectIds: resource.data.amalgamation_subject_ids ?? [],
      meanings: [],
      readings: [],
      primaryReadings: [],
      alternateReadings: [],
      contextSentences: [],
      partsOfSpeech: [],
      audioUrls: [],
    })))
    store.saveMarkers({
      assignmentsUpdatedAfter: 'a',
      studyMaterialsUpdatedAfter: 'b',
      subjectsUpdatedAfter: 'c',
      voiceActorsUpdatedAfter: 'd',
      reviewStatsUpdatedAfter: 'e',
    })
    store.saveUser({ username: 'demo' })
    store.close()

    const reopened = new CatalogStore(dbPath)
    const snapshot = reopened.load()
    expect(snapshot.subjects).toHaveLength(DEMO_SUBJECTS.length)
    expect(snapshot.markers.subjectsUpdatedAfter).toBe('c')
    expect(snapshot.user).toEqual({ username: 'demo' })
    reopened.close()
  })
})

describe('session persistence and offline behaviour', () => {
  it('caches the catalogue and answers from cache when the network is down', async () => {
    const dir = tempDir()
    const dbPath = join(dir, 'cache.db')
    const settingsPath = join(dir, 'settings.json')

    const online = mockApi()
    const first = new Session({ dbPath, settingsPath, fetchImpl: online.fetchImpl })
    await first.login('token')
    expect(first.isLoggedIn).toBe(true)
    expect(first.isOffline()).toBe(false)
    expect(first.dashboard().reviewsAvailable).toBe(5)

    // Second run: the API is unreachable, the cache answers instead.
    const offline = new Session({ dbPath, settingsPath, fetchImpl: failingFetch() })
    await offline.login('token')
    expect(offline.isLoggedIn).toBe(true)
    expect(offline.isOffline()).toBe(true)
    expect(offline.dashboard().reviewsAvailable).toBe(5)
  })

  it('queues a review while offline and flushes it on the next sync', async () => {
    const dir = tempDir()
    const dbPath = join(dir, 'cache.db')
    const settingsPath = join(dir, 'settings.json')

    const online = mockApi()
    const first = new Session({ dbPath, settingsPath, fetchImpl: online.fetchImpl })
    await first.login('token')

    // Offline session: writes fail and must be queued.
    const offline = new Session({
      dbPath,
      settingsPath,
      fetchImpl: mockApi({ failWrites: true }).fetchImpl,
      settings: { reviewOrder: 'level' },
    })
    await offline.login('token')
    offline.startReview()
    offline.reviewAnswer('sun')
    offline.reviewAnswer('nichi')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const inspector = new CatalogStore(dbPath)
    const queued = listPendingProgress(inspector.db)
    expect(queued.length).toBeGreaterThan(0)
    expect(queued[0]?.progress.isLesson).toBe(false)
    inspector.close()

    // Back online: the next login already flushes queued writes, so the POST lands there.
    const recovered = new Session({ dbPath, settingsPath, fetchImpl: online.fetchImpl })
    await recovered.login('token')

    expect(online.reviewsSent.length).toBeGreaterThan(0)
    const flushed = await recovered.sync()
    expect(flushed.offline).toBe(false)

    const after = new CatalogStore(dbPath)
    expect(listPendingProgress(after.db)).toEqual([])
    after.close()
  })

  it('persists settings the UI writes', async () => {
    const dir = tempDir()
    const session = new Session({
      dbPath: join(dir, 'cache.db'),
      settingsPath: join(dir, 'settings.json'),
      fetchImpl: mockApi().fetchImpl,
    })
    const updated = session.updateSettings({ showKanaOnlyVocab: false, reviewBatchSize: 3 })
    expect(updated.showKanaOnlyVocab).toBe(false)
    expect(loadSettings(join(dir, 'settings.json')).reviewBatchSize).toBe(3)
  })
})
