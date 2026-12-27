// Local Hán Việt lookup backed by the bundled dictionary (dist/hanviet.tsv.gz, shipped as a
// Tauri resource and built by scripts/build-hanviet.mjs from the Mazii Yomitan release).
//
// The gz holds ~175k Japanese words with their Hán Việt reading. We only keep the words the
// WaniKani catalogue actually has, so the table in cache.db stays around 8k rows and there is
// no network traffic while reviewing.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { Database } from '../db/sqlite.js'

export interface HanVietEntry {
  han: string
  reading: string
}

/**
 * The bundled dictionary: `TSURUKAME_HANVIET_DICT` overrides it (for tests or a manual
 * install); otherwise `hanviet.tsv.gz` next to the running server (dist/ in dev,
 * /usr/lib/Tsurukame/ in the .deb).
 */
export function hanVietDictPath(): string | undefined {
  const fromEnv = process.env.TSURUKAME_HANVIET_DICT
  if (fromEnv !== undefined && fromEnv !== '') {
    return existsSync(fromEnv) ? fromEnv : undefined
  }
  const script = process.argv[1]
  if (script === undefined) {
    return undefined
  }
  const candidate = join(dirname(script), 'hanviet.tsv.gz')
  return existsSync(candidate) ? candidate : undefined
}

/** Identifies the dictionary file so a rebuilt bundle triggers a re-import. */
function sourceId(path: string): string {
  const stat = statSync(path)
  return `${stat.size}:${Math.trunc(stat.mtimeMs)}`
}

/**
 * True when the cache table already came from this exact dictionary file. Pass
 * `expectedWords` (the catalogue size) to also require that the import saw this many
 * subjects — a sync that adds words must trigger a new import.
 */
export function hanVietIsImported(db: Database, expectedWords?: number): boolean {
  const path = hanVietDictPath()
  if (path === undefined) {
    return false
  }
  const row = db.prepare('SELECT value FROM hanviet_meta WHERE key = ?').get('source') as
    | { value?: string }
    | undefined
  if (row?.value !== sourceId(path)) {
    return false
  }
  if (expectedWords === undefined) {
    return true
  }
  const words = db.prepare('SELECT value FROM hanviet_meta WHERE key = ?').get('words') as
    | { value?: string }
    | undefined
  return Number(words?.value ?? -1) === expectedWords
}

/**
 * Fills `hanviet` with the catalogue words the dictionary knows. Returns the row count
 * (0 when the dictionary is missing, which leaves the app without Hán Việt but working).
 */
export function importHanViet(db: Database, words: Iterable<string>): number {
  const path = hanVietDictPath()
  if (path === undefined) {
    return 0
  }
  const wanted = new Set(words)
  const text = gunzipSync(readFileSync(path)).toString('utf8')
  const insert = db.prepare('INSERT OR REPLACE INTO hanviet (word, reading, han) VALUES (?, ?, ?)')
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM hanviet')
    let rows = 0
    for (const line of text.split('\n')) {
      const [word, reading, han] = line.split('\t')
      if (word === undefined || han === undefined || !wanted.has(word)) {
        continue
      }
      insert.run(word, reading ?? '', han)
      rows++
    }
    const meta = db.prepare('INSERT OR REPLACE INTO hanviet_meta (key, value) VALUES (?, ?)')
    meta.run('source', sourceId(path))
    meta.run('words', String(wanted.size))
    db.exec('COMMIT')
    return rows
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/**
 * Imports once per dictionary file / catalogue load; cheap no-op afterwards. An empty
 * catalogue is left alone on purpose: marking the import done with zero words would hide
 * the dictionary for good (the catalogue is only loaded after login).
 */
export function ensureHanViet(db: Database, words: Iterable<string>): number {
  const list = [...words]
  if (list.length === 0 || hanVietIsImported(db, list.length)) {
    return 0
  }
  return importHanViet(db, list)
}

/** How long a "Mazii has nothing for this word" answer is trusted before asking again. */
export const MAZII_MISS_TTL_SECONDS = 30 * 24 * 60 * 60

export interface RemoteHanViet {
  han: string
  reading: string
  fetchedAt: number
}

/** The cached Mazii answer for a word, or undefined when it was never asked. */
export function lookupRemoteHanViet(db: Database, word: string): RemoteHanViet | undefined {
  const row = db
    .prepare('SELECT han, reading, fetched_at FROM hanviet_remote WHERE word = ?')
    .get(word) as { han?: string | null; reading?: string | null; fetched_at?: number } | undefined
  if (row === undefined) {
    return undefined
  }
  return { han: row.han ?? '', reading: row.reading ?? '', fetchedAt: row.fetched_at ?? 0 }
}

/** Stores one Mazii answer; `entry === null` records the miss (han = ''). */
export function saveRemoteHanViet(
  db: Database,
  word: string,
  entry: HanVietEntry | null,
  now: number = Math.trunc(Date.now() / 1000),
): void {
  db.prepare(
    'INSERT OR REPLACE INTO hanviet_remote (word, han, reading, fetched_at) VALUES (?, ?, ?, ?)',
  ).run(word, entry?.han ?? '', entry?.reading ?? '', now)
}

export function lookupHanViet(db: Database, word: string): HanVietEntry | undefined {
  const row = db.prepare('SELECT han, reading FROM hanviet WHERE word = ?').get(word) as
    | { han?: string; reading?: string }
    | undefined
  if (row?.han === undefined || row.han === '') {
    return undefined
  }
  return { han: row.han, reading: row.reading ?? '' }
}
