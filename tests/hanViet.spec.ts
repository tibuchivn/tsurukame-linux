// The Hán Việt dictionary is bundled (dist/hanviet.tsv.gz) and only catalogue words are
// imported into cache.db. These tests use a tiny gz of their own; the real file is ~175k
// words and is never needed here.
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { migrate } from '../src/db/migrations.js'
import { DatabaseSync, type Database } from '../src/db/sqlite.js'
import {
  ensureHanViet,
  hanVietDictPath,
  hanVietIsImported,
  importHanViet,
  lookupHanViet,
  lookupHanVietKanji,
} from '../src/server/hanViet.js'

function freshDb(): Database {
  const db = new DatabaseSync(':memory:')
  migrate(db, 0)
  return db
}

const previous = process.env.TSURUKAME_HANVIET_DICT
let dictPath = ''

beforeEach(() => {
  dictPath = path.join(mkdtempSync(path.join(tmpdir(), 'hanviet-')), 'hanviet.tsv.gz')
  writeFileSync(
    dictPath,
    gzipSync(
      Buffer.from(
        '日\tひ\tNHẬT\tmặt trời\n' +
          '食べる\tたべる\tTHỰC\tăn\n' +
          '崖っぷち\tがけっぷち\tNHAI\tvực núi\n' +
          '破壊\tはかい\tPHÁ HOẠI\tsự phá hoại; sự phá hủy\n' +
          '壊す\tこわす\tHOẠI\tđánh vỡ\n',
        'utf8',
      ),
    ),
  )
  process.env.TSURUKAME_HANVIET_DICT = dictPath
})

afterEach(() => {
  if (previous === undefined) {
    delete process.env.TSURUKAME_HANVIET_DICT
  } else {
    process.env.TSURUKAME_HANVIET_DICT = previous
  }
})

describe('bundled Hán Việt dictionary', () => {
  it('finds the gz next to the running server when no override is set', () => {
    delete process.env.TSURUKAME_HANVIET_DICT
    // In tests process.argv[1] is vitest, so there is no dictionary next to it -> undefined,
    // but the lookup must never throw.
    expect(hanVietDictPath() === undefined || hanVietDictPath()?.endsWith('hanviet.tsv.gz')).toBe(true)
  })

  it('imports only the words the catalogue asks for', () => {
    const db = freshDb()
    expect(importHanViet(db, ['日', '食べる', '存在しない'])).toBe(2)
    expect(lookupHanViet(db, '日')).toEqual({ han: 'NHẬT', reading: 'ひ', mean: 'mặt trời' })
    expect(lookupHanViet(db, '食べる')).toEqual({ han: 'THỰC', reading: 'たべる', mean: 'ăn' })
    // In the dictionary but not in the catalogue.
    expect(lookupHanViet(db, '崖っぷち')).toBeUndefined()
    // Not in the dictionary at all.
    expect(lookupHanViet(db, '存在しない')).toBeUndefined()
    db.close()
  })

  it('keeps the Vietnamese senses and derives per-kanji Hán Việt from the compounds', () => {
    const db = freshDb()
    importHanViet(db, ['日', '食べる', '破壊', '壊す'])
    expect(lookupHanViet(db, '破壊')).toEqual({
      han: 'PHÁ HOẠI',
      reading: 'はかい',
      mean: 'sự phá hoại; sự phá hủy',
    })
    // No single-character 壊 row in the dictionary: the compounds give it HOẠI anyway.
    expect(lookupHanViet(db, '壊')).toBeUndefined()
    expect(lookupHanVietKanji(db, '壊')).toBe('HOẠI')
    expect(lookupHanVietKanji(db, '破')).toBe('PHÁ')
    expect(lookupHanVietKanji(db, '存')).toBeUndefined()
    db.close()
  })

  it('records the dictionary file and does not import again', () => {
    const db = freshDb()
    expect(hanVietIsImported(db)).toBe(false)
    expect(ensureHanViet(db, ['日'])).toBe(1)
    expect(hanVietIsImported(db)).toBe(true)
    expect(ensureHanViet(db, ['日'])).toBe(0)
    expect(lookupHanViet(db, '日')?.han).toBe('NHẬT')
    db.close()
  })

  it('imports again when the catalogue grows', () => {
    const db = freshDb()
    expect(ensureHanViet(db, ['日'])).toBe(1)
    expect(hanVietIsImported(db, 1)).toBe(true)
    // A sync added a word: the new subject gets its Hán Việt without waiting for a restart.
    expect(ensureHanViet(db, ['日', '山', '食べる'])).toBe(2)
    expect(lookupHanViet(db, '食べる')?.han).toBe('THỰC')
    db.close()
  })

  it('stays quiet when the dictionary file is missing', () => {
    process.env.TSURUKAME_HANVIET_DICT = path.join(tmpdir(), 'no-such-dict.tsv.gz')
    const db = freshDb()
    expect(hanVietDictPath()).toBeUndefined()
    expect(importHanViet(db, ['日'])).toBe(0)
    expect(lookupHanViet(db, '日')).toBeUndefined()
    expect(hanVietIsImported(db)).toBe(false)
    db.close()
  })

  it('re-imports when the dictionary file changes', () => {
    const db = freshDb()
    ensureHanViet(db, ['日'])
    writeFileSync(
      dictPath,
      gzipSync(Buffer.from('日\tひ\tNHỰT\n', 'utf8')),
    )
    // Same size but a different mtime -> the source marker changes.
    const later = new Date(Date.now() + 5000)
    utimesSync(dictPath, later, later)
    expect(hanVietIsImported(db)).toBe(false)
    expect(ensureHanViet(db, ['日'])).toBe(1)
    expect(lookupHanViet(db, '日')?.han).toBe('NHỰT')
    db.close()
  })
})
