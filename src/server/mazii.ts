// Mazii fallback for Hán Việt: only used when the bundled dictionary has no entry for a
// word. It is the same JSON endpoint mazii.net's own web app calls (no key, no account).
//
// The answer is cached in cache.db (see hanviet_remote), so a word is asked at most once;
// network failures are never cached, so being offline does not poison the cache.
import type { HanVietEntry } from './hanViet.js'

export const MAZII_SEARCH_URL = 'https://mazii.net/api/search'

const KANJI_CHAR = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const KANA_ONLY = /^[\u3040-\u30ff\u30fc]+$/

/**
 * Hán Việt is the Sino-Japanese reading of kanji, so a kana-only word (ページ) has none and
 * Mazii's fuzzy search would only return some unrelated kanji entry for it.
 */
export function hasKanji(word: string): boolean {
  return KANJI_CHAR.test(word)
}
export const MAZII_TIMEOUT_MS = 4000

/** `TSURUKAME_NO_MAZII=1` turns the remote lookup off (tests, or a fully offline install). */
export function maziiDisabled(): boolean {
  return process.env.TSURUKAME_NO_MAZII === '1'
}

/**
 * Pulls the Hán Việt out of a search response. Mazii answers with
 * `{ found, data: [{ word, han, pronunciation: [{ kana }], ... }] }`.
 *
 * Mazii's search is fuzzy — asking for 二万 returns 万万 (VẠN VẠN) and 〜円 returns 円 — so an
 * answer is only trusted when the entry really is the word:
 *   1. the entry's `word` equals the query;
 *   2. the query's reading equals the entry's kana, which is how a word written with kana
 *      (朝ごはん) matches Mazii's kanji form (朝ご飯, あさごはん);
 *   3. the entry is the kanji part of a する-verb (算定する -> 算定, さんてい), i.e. it is a
 *      prefix of the query, the rest is kana, and its kana starts the query's reading.
 * Anything else is treated as "no Hán Việt" rather than showing a wrong one.
 */
export function parseMaziiHanViet(
  word: string,
  payload: unknown,
  expectedReading?: string,
): HanVietEntry | null {
  const data = (payload as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) {
    return null
  }
  const entries = data.filter(
    (entry): entry is Record<string, unknown> =>
      typeof (entry as { han?: unknown } | null)?.han === 'string' &&
      (entry as { han: string }).han.trim() !== '',
  )
  const kanaOf = (entry: Record<string, unknown>): string => {
    const pronunciation = entry.pronunciation
    if (!Array.isArray(pronunciation)) {
      return ''
    }
    const first = pronunciation[0] as { kana?: unknown } | undefined
    return typeof first?.kana === 'string' ? first.kana : ''
  }
  const exact = entries.find((entry) => entry.word === word)
  const knownReading = expectedReading !== undefined && expectedReading !== ''
  const sameReading = knownReading
    ? entries.find((entry) => kanaOf(entry) === expectedReading)
    : undefined
  const verbStem = knownReading
    ? entries.find((entry) => {
        if (typeof entry.word !== 'string' || entry.word.length === 0) {
          return false
        }
        const rest = word.slice(entry.word.length)
        const kana = kanaOf(entry)
        return (
          word.startsWith(entry.word) &&
          rest.length > 0 &&
          KANA_ONLY.test(rest) &&
          kana.length > 0 &&
          expectedReading.startsWith(kana)
        )
      })
    : undefined
  const chosen = exact ?? sameReading ?? verbStem
  if (chosen === undefined) {
    return null
  }
  const shortMean = typeof chosen.short_mean === 'string' ? chosen.short_mean.trim() : ''
  return { han: String(chosen.han).trim(), reading: kanaOf(chosen), mean: shortMean }
}

/**
 * Asks Mazii for one word. Resolves to null when Mazii has no Hán Việt for it (cacheable)
 * and throws when the request itself failed (not cacheable).
 */
export async function fetchMaziiHanViet(
  word: string,
  fetchImpl: typeof fetch = fetch,
  expectedReading?: string,
  timeoutMs: number = MAZII_TIMEOUT_MS,
): Promise<HanVietEntry | null> {
  const response = await fetchImpl(MAZII_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://mazii.net',
      Referer: 'https://mazii.net/',
    },
    body: JSON.stringify({ dict: 'javi', type: 'word', query: word, page: 1, limit: 5 }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) {
    throw new Error(`Mazii answered ${response.status}`)
  }
  return parseMaziiHanViet(word, await response.json(), expectedReading)
}
