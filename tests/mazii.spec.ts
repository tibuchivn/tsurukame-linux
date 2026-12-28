// The Mazii fallback for words the bundled Hán Việt dictionary lacks: parsing, request
// shape, and the two-level cache in Session (hit forever, miss for a month, errors not at all).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

import { afterEach, describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'
import {
  fetchMaziiHanViet,
  MAZII_SEARCH_URL,
  parseMaziiHanViet,
} from '../src/server/mazii.js'

type Call = { url: string; init?: RequestInit }

function maziiResponse(han: string | null, word: string, kana = 'しゅうり'): Response {
  return new Response(
    JSON.stringify({
      status: 200,
      found: han !== null,
      data: han === null ? [] : [{ word, han, pronunciation: [{ kana }] }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

describe('parseMaziiHanViet', () => {
  it('reads han and the first kana reading', () => {
    const payload = {
      found: true,
      data: [{ word: '修理', han: 'TU LÍ', pronunciation: [{ kana: 'しゅうり' }] }],
    }
    expect(parseMaziiHanViet('修理', payload)).toEqual({ han: 'TU LÍ', reading: 'しゅうり', mean: '' })
  })

  it('prefers the exact word over an earlier fuzzy hit', () => {
    const payload = {
      data: [
        { word: '頁', han: 'HIỆT', pronunciation: [] },
        { word: 'ページ', han: 'HIỆT', pronunciation: [{ kana: 'ページ' }] },
      ],
    }
    expect(parseMaziiHanViet('ページ', payload)).toEqual({ han: 'HIỆT', reading: 'ページ', mean: '' })
  })

  it('returns null when Mazii has no han, or nothing at all', () => {
    expect(parseMaziiHanViet('ページ', { data: [{ word: 'ページ', han: '' }] })).toBeNull()
    expect(parseMaziiHanViet('ページ', { data: [] })).toBeNull()
    expect(parseMaziiHanViet('ページ', {})).toBeNull()
    expect(parseMaziiHanViet('ページ', null)).toBeNull()
  })

  it('tolerates entries without pronunciation', () => {
    expect(parseMaziiHanViet('頁', { data: [{ word: '頁', han: 'HIỆT' }] })).toEqual({
      han: 'HIỆT',
      reading: '',
      mean: '',
    })
  })

  it('rejects a fuzzy hit that is a different word (二万 -> 万万)', () => {
    const payload = {
      data: [
        { word: '万万', han: 'VẠN VẠN', pronunciation: [{ kana: 'ばんばん' }] },
        { word: '万', han: 'VẠN', pronunciation: [{ kana: 'まん' }] },
      ],
    }
    // No exact word and no reading to confirm it with: better nothing than 万's reading.
    expect(parseMaziiHanViet('二万', payload)).toBeNull()
    expect(parseMaziiHanViet('二万', payload, 'にまん')).toBeNull()
  })

  it('accepts the kanji stem of a する-verb (算定する -> 算定)', () => {
    const payload = { data: [{ word: '算定', han: 'TOÁN ĐỊNH', pronunciation: [{ kana: 'さんてい' }] }] }
    expect(parseMaziiHanViet('算定する', payload, 'さんていする')).toEqual({
      han: 'TOÁN ĐỊNH',
      reading: 'さんてい',
      mean: '',
    })
    // Without the reading to confirm it, a prefix alone is not enough.
    expect(parseMaziiHanViet('算定する', payload)).toBeNull()
    expect(parseMaziiHanViet('算定する', payload, 'けいさん')).toBeNull()
  })

  it('accepts the kanji form when the reading confirms it (朝ごはん -> 朝ご飯)', () => {
    const payload = {
      data: [{ word: '朝ご飯', han: 'TRIÊU PHẠN', pronunciation: [{ kana: 'あさごはん' }] }],
    }
    expect(parseMaziiHanViet('朝ごはん', payload, 'あさごはん')).toEqual({
      han: 'TRIÊU PHẠN',
      reading: 'あさごはん',
      mean: '',
    })
    // A different reading is not the word we asked about.
    expect(parseMaziiHanViet('朝ごはん', payload, 'ちょうはん')).toBeNull()
  })
})

describe('fetchMaziiHanViet', () => {
  it('POSTs the javi word search and parses the answer', async () => {
    const calls: Call[] = []
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      return maziiResponse('TU LÍ', '修理')
    }) as typeof fetch

    expect(await fetchMaziiHanViet('修理', fake)).toEqual({ han: 'TU LÍ', reading: 'しゅうり', mean: '' })
    expect(calls[0]?.url).toBe(MAZII_SEARCH_URL)
    expect(calls[0]?.init?.method).toBe('POST')
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>
    expect(body).toMatchObject({ dict: 'javi', type: 'word', query: '修理' })
  })

  it('throws on an HTTP error so the caller can avoid caching it', async () => {
    const fake = (async () => new Response('nope', { status: 503 })) as typeof fetch
    await expect(fetchMaziiHanViet('修理', fake)).rejects.toThrow('Mazii answered 503')
  })
})

describe('Session.hanVietOnline (Mazii fallback)', () => {
  const previous = process.env.TSURUKAME_NO_MAZII
  const previousDict = process.env.TSURUKAME_HANVIET_DICT
  const dirs: string[] = []

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.TSURUKAME_NO_MAZII
    } else {
      process.env.TSURUKAME_NO_MAZII = previous
    }
    if (previousDict === undefined) {
      delete process.env.TSURUKAME_HANVIET_DICT
    } else {
      process.env.TSURUKAME_HANVIET_DICT = previousDict
    }
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  async function sessionWith(
    fake: typeof fetch,
    settings: { maziiIntegration?: boolean } = {},
  ): Promise<Session> {
    delete process.env.TSURUKAME_NO_MAZII
    const dir = mkdtempSync(join(tmpdir(), 'tsurukame-mazii-'))
    dirs.push(dir)
    const session = new Session({
      demo: true,
      dbPath: join(dir, 'cache.db'),
      maziiFetch: fake,
      settings: { reviewOrder: 'level', maziiIntegration: true, ...settings },
    })
    await session.login('demo')
    return session
  }

  it('answers from the bundled dictionary without asking Mazii', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse('TRANH', '朝ごはん')
    }) as typeof fetch
    // A tiny dictionary that knows 山 only; ページ (kana only) stays a miss.
    const dict = join(mkdtempSync(join(tmpdir(), 'tsurukame-dict-')), 'hanviet.tsv.gz')
    writeFileSync(dict, gzipSync(Buffer.from('山\tさん\tSAN\n', 'utf8')))
    process.env.TSURUKAME_HANVIET_DICT = dict
    const session = await sessionWith(fake)

    expect(await session.hanVietOnline('山')).toMatchObject({ han: 'SAN' })
    expect(asked).toBe(0)
  })

  it('asks Mazii once and serves the next lookup from cache.db', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse('TRANH', '朝ごはん', 'あさごはん')
    }) as typeof fetch
    const session = await sessionWith(fake)

    expect(await session.hanVietOnline('朝ごはん')).toEqual({
      word: '朝ごはん',
      han: 'TRANH',
      reading: 'あさごはん',
      mean: '',
    })
    expect(asked).toBe(1)

    expect(await session.hanVietOnline('朝ごはん')).toMatchObject({ han: 'TRANH' })
    expect(asked).toBe(1)
  })

  it('caches a miss so a word Mazii does not know is not asked again', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse(null, '朝ごはん')
    }) as typeof fetch
    const session = await sessionWith(fake)

    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(asked).toBe(1)
  })

  it('does not cache a failed request, so the next attempt retries', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return new Response('down', { status: 500 })
    }) as typeof fetch
    const session = await sessionWith(fake)

    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(asked).toBe(2)
  })

  it('stays offline-safe: TSURUKAME_NO_MAZII=1 never calls out', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse('TRANH', '朝ごはん')
    }) as typeof fetch
    const session = await sessionWith(fake)
    process.env.TSURUKAME_NO_MAZII = '1'
    // A kanji word (so the kana-only guard is not what answers null) that only Mazii knows.
    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(asked).toBe(0)
  })

  it('hides everything and never calls out when maziiIntegration is off (the default)', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse('TRANH', '朝ごはん', 'あさごはん')
    }) as typeof fetch
    const session = await sessionWith(fake, { maziiIntegration: false })

    expect(session.hanViet('山')).toBeNull()
    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(await session.hanVietOnline('山')).toBeNull()
    expect(asked).toBe(0)
  })

  it('answers a single kanji from the dictionary compounds without an API call', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse('HOẠI', '壊', 'こわす')
    }) as typeof fetch
    const dict = join(mkdtempSync(join(tmpdir(), 'tsurukame-dict-')), 'hanviet.tsv.gz')
    writeFileSync(
      dict,
      gzipSync(
        Buffer.from(
          '破壊\tはかい\tPHÁ HOẠI\tsự phá hoại; sự phá hủy\n壊す\tこわす\tHOẠI\tđánh vỡ\n',
          'utf8',
        ),
      ),
    )
    process.env.TSURUKAME_HANVIET_DICT = dict
    const session = await sessionWith(fake)

    // 壊 is not a dictionary word, but the compounds vote HOẠI for it.
    expect(await session.hanVietOnline('壊')).toMatchObject({ word: '壊', han: 'HOẠI' })
    expect(asked).toBe(0)
  })

  it('serves the Vietnamese senses with the Hán Việt', async () => {
    const fake = (async () => maziiResponse(null, '食べる')) as typeof fetch
    const dict = join(mkdtempSync(join(tmpdir(), 'tsurukame-dict-')), 'hanviet.tsv.gz')
    writeFileSync(dict, gzipSync(Buffer.from('食べる\tたべる\tTHỰC\tăn\n', 'utf8')))
    process.env.TSURUKAME_HANVIET_DICT = dict
    const session = await sessionWith(fake)
    expect(session.hanViet('食べる')).toMatchObject({ han: 'THỰC', mean: 'ăn' })
  })

  it('never asks Mazii for a kana-only word (ページ has no Hán Việt)', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return maziiResponse('TRANG', 'ページ', 'ページ')
    }) as typeof fetch
    const session = await sessionWith(fake)

    expect(await session.hanVietOnline('ページ')).toBeNull()
    expect(asked).toBe(0)
  })

  it('caches a rejected fuzzy answer as a miss instead of showing it', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      return new Response(
        JSON.stringify({ data: [{ word: '万万', han: 'VẠN VẠN', pronunciation: [{ kana: 'ばんばん' }] }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch
    const session = await sessionWith(fake)

    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(await session.hanVietOnline('朝ごはん')).toBeNull()
    expect(asked).toBe(1)
  })

  it('shares one in-flight request between two lookups of the same word', async () => {
    let asked = 0
    const fake = (async () => {
      asked += 1
      await new Promise((resolve) => setTimeout(resolve, 20))
      return maziiResponse('TRANH', '朝ごはん', 'あさごはん')
    }) as typeof fetch
    const session = await sessionWith(fake)

    const [a, b] = await Promise.all([
      session.hanVietOnline('朝ごはん'),
      session.hanVietOnline('朝ごはん'),
    ])
    expect(a?.han).toBe('TRANH')
    expect(b?.han).toBe('TRANH')
    expect(asked).toBe(1)
  })
})
