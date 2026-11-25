// The first sync writes the whole catalogue at once; with one transaction per row it
// took ~87s for 9000 subjects (each row an autocommit + fsync). This pins the bulk path.
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { parseSubject } from '../src/api/parse.js'
import { CatalogStore } from '../src/db/catalog.js'
import { fileLoggingEnabled, logPath, log } from '../src/log.js'

const dirs: string[] = []

function tempPath(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'tsurukame-write-'))
  dirs.push(dir)
  return join(dir, name)
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function subjectWire(id: number): Parameters<typeof parseSubject>[0] {
  // Only the fields `parseSubject` reads matter here; the cast keeps the fixture short.
  return {
    id,
    object: 'kanji',
    url: `https://api.wanikani.com/v2/subjects/${id}`,
    data_updated_at: '2026-11-01T00:00:00.000000Z',
    data: {
      level: (id % 60) + 1,
      slug: `s${id}`,
      characters: '日',
      document_url: 'https://www.wanikani.com/kanji/x',
      meanings: [{ meaning: 'Sun', primary: true, accepted_answer: true }],
      readings: [{ reading: 'にち', primary: true, accepted_answer: true, type: 'onyomi' }],
      component_subject_ids: [],
      amalgamation_subject_ids: [],
      visually_similar_subject_ids: [],
      meaning_mnemonic: 'The sun is a day.',
      reading_mnemonic: 'nyan',
    },
  } as unknown as Parameters<typeof parseSubject>[0]
}

describe('catalogue bulk writes', () => {
  it('stores 3000 subjects and reads them back quickly', () => {
    const path = tempPath('cache.db')
    const store = new CatalogStore(path)
    const subjects = Array.from({ length: 3000 }, (_, index) => parseSubject(subjectWire(9000 + index)))

    const saveStart = Date.now()
    store.saveSubjects(subjects)
    const saveMs = Date.now() - saveStart

    const loaded = store.load()
    store.close()

    expect(loaded.subjects).toHaveLength(3000)
    // Was minutes-with-fsync territory before the transaction; keep a generous ceiling
    // so the test is about the class of bug, not about this machine's disk speed.
    expect(saveMs).toBeLessThan(5000)
    expect(statSync(path).size).toBeGreaterThan(0)
  })

  it('uses WAL and NORMAL sync so a batch costs one flush', () => {
    const store = new CatalogStore(tempPath('cache.db'))
    const journalMode = store.db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }
    const synchronous = store.db.prepare('PRAGMA synchronous').get() as { synchronous: number }
    store.close()

    expect(String(journalMode.journal_mode).toLowerCase()).toBe('wal')
    // 1 == NORMAL
    expect(Number(synchronous.synchronous)).toBe(1)
  })

  it('rolls back a failed batch instead of leaving half the rows', () => {
    const store = new CatalogStore(tempPath('cache.db'))
    const good = parseSubject(subjectWire(1))
    const broken = { ...good, id: 2 } as unknown as ReturnType<typeof parseSubject>
    // A payload JSON cannot represent breaks JSON.stringify mid-batch.
    const circular: Record<string, unknown> = {}
    circular.self = circular
    ;(broken as unknown as Record<string, unknown>).weird = circular

    expect(() => store.saveSubjects([good, broken])).toThrow()
    expect(store.load().subjects).toHaveLength(0)
    store.close()
  })
})

describe('log file', () => {
  it('stays out of the real log while tests run', () => {
    // Vitest sets VITEST=true; an explicit TSURUKAME_LOG overrides it.
    const previous = process.env.TSURUKAME_LOG
    delete process.env.TSURUKAME_LOG
    try {
      expect(process.env.VITEST).toBe('true')
      expect(fileLoggingEnabled()).toBe(false)
      process.env.TSURUKAME_LOG = '/tmp/explicit.log'
      expect(fileLoggingEnabled()).toBe(true)
    } finally {
      if (previous === undefined) {
        delete process.env.TSURUKAME_LOG
      } else {
        process.env.TSURUKAME_LOG = previous
      }
    }
  })

  it('writes lines to the configured path', async () => {
    const path = tempPath('server.log')
    process.env.TSURUKAME_LOG = path
    try {
      expect(logPath()).toBe(path)
      log('info', 'hello', { a: 1 })
      const { readFileSync } = await import('node:fs')
      const text = readFileSync(path, 'utf8')
      expect(text).toContain('[info] hello')
      expect(text).toContain('"a":1')
    } finally {
      delete process.env.TSURUKAME_LOG
    }
  })
})
