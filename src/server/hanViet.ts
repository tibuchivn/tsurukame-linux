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
  /** Vietnamese senses ("sự phá hoại; sự phá hủy") when the dictionary has them. */
  mean?: string
}

const KANJI_CHAR = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g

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
  const insert = db.prepare(
    'INSERT OR REPLACE INTO hanviet (word, reading, han, mean) VALUES (?, ?, ?, ?)',
  )
  // kanji -> syllable -> votes, from every word whose Hán Việt has as many syllables as
  // the word has kanji (破壊 = PHÁ HOẠI votes 破=PHÁ, 壊=HOẠI). The bundled dictionary has no
  // entry for some single kanji (壊), so this is how their Hán Việt is recovered.
  const votes = new Map<string, Map<string, number>>()
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM hanviet')
    db.exec('DELETE FROM hanviet_kanji')
    let rows = 0
    for (const line of text.split('\n')) {
      const [word, reading, han, mean] = line.split('\t')
      if (word === undefined || han === undefined) {
        continue
      }
      if (wanted.has(word)) {
        insert.run(word, reading ?? '', han, mean ?? '')
        rows++
      }
      const chars = word.match(KANJI_CHAR)
      if (chars === null || chars.length === 0) {
        continue
      }
      const syllables = han.trim().split(/\s+/)
      if (syllables.length !== chars.length) {
        continue
      }
      chars.forEach((char, index) => {
        const counts = votes.get(char) ?? new Map<string, number>()
        const syllable = syllables[index] as string
        counts.set(syllable, (counts.get(syllable) ?? 0) + 1)
        votes.set(char, counts)
      })
    }
    const insertKanji = db.prepare(
      'INSERT OR REPLACE INTO hanviet_kanji (kanji, han, votes) VALUES (?, ?, ?)',
    )
    for (const [kanji, counts] of votes) {
      let best = ''
      let bestCount = -1
      for (const [syllable, count] of counts) {
        if (count > bestCount) {
          best = syllable
          bestCount = count
        }
      }
      insertKanji.run(kanji, best, bestCount)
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
  mean: string
  fetchedAt: number
}

/** The cached Mazii answer for a word, or undefined when it was never asked. */
export function lookupRemoteHanViet(db: Database, word: string): RemoteHanViet | undefined {
  const row = db
    .prepare('SELECT han, reading, mean, fetched_at FROM hanviet_remote WHERE word = ?')
    .get(word) as
    | { han?: string | null; reading?: string | null; mean?: string | null; fetched_at?: number }
    | undefined
  if (row === undefined) {
    return undefined
  }
  return {
    han: row.han ?? '',
    reading: row.reading ?? '',
    mean: row.mean ?? '',
    fetchedAt: row.fetched_at ?? 0,
  }
}

/** Stores one Mazii answer; `entry === null` records the miss (han = ''). */
export function saveRemoteHanViet(
  db: Database,
  word: string,
  entry: HanVietEntry | null,
  now: number = Math.trunc(Date.now() / 1000),
): void {
  db.prepare(
    'INSERT OR REPLACE INTO hanviet_remote (word, han, reading, mean, fetched_at) VALUES (?, ?, ?, ?, ?)',
  ).run(word, entry?.han ?? '', entry?.reading ?? '', entry?.mean ?? '', now)
}

export function lookupHanViet(db: Database, word: string): HanVietEntry | undefined {
  const row = db.prepare('SELECT han, reading, mean FROM hanviet WHERE word = ?').get(word) as
    | { han?: string; reading?: string; mean?: string }
    | undefined
  if (row?.han === undefined || row.han === '') {
    return undefined
  }
  return { han: row.han, reading: row.reading ?? '', mean: row.mean ?? '' }
}

/**
 * Hán Việt of a single kanji, using the table derived from the dictionary's compounds
 * (壊 -> HOẠI). Undefined when no compound ever gave that kanji a syllable.
 */
export function lookupHanVietKanji(db: Database, kanji: string): string | undefined {
  const row = db.prepare('SELECT han FROM hanviet_kanji WHERE kanji = ?').get(kanji) as
    | { han?: string }
    | undefined
  return row?.han !== undefined && row.han !== '' ? row.han : undefined
}
