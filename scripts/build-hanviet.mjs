#!/usr/bin/env node
// Builds the bundled Hán Việt dictionary: dist/hanviet.tsv.gz
//
// Source: the Mazii-to-Yomitan release zip (PainterHalver/mazii_to_yomichan), which packs
// the Mazii Japanese-Vietnamese dictionary as Yomitan term banks. The first line of each
// entry's glossary is the Hán Việt reading in upper case (日 -> NHẬT, 食べる -> THỰC); the
// numbered lines below it are the Vietnamese senses.
//
// We keep "word <tab> reading <tab> hán việt <tab> nghĩa tiếng Việt" (~5.9 MB gzipped) and
// ship that as a Tauri resource.
// The generated file is NOT committed (Mazii data is theirs); the build downloads the zip
// once into ~/.cache/tsurukame and reuses it.
//
// Usage: node scripts/build-hanviet.mjs [--force]

import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, inflateRawSync } from 'node:zlib'

const DICT_URL =
  process.env.TSURUKAME_HANVIET_URL ??
  'https://github.com/PainterHalver/mazii_to_yomichan/releases/download/Mazii_Yomichan_Dict/mazii_yomichan_1.1.zip'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const cacheDir = path.join(homedir(), '.cache', 'tsurukame')
const zipPath = path.join(cacheDir, path.basename(DICT_URL))
const outPath = path.join(repo, 'dist', 'hanviet.tsv.gz')

const force = process.argv.includes('--force')

/** Minimal zip reader: enough for the Yomitan release (stored or deflated entries). */
function listZipEntries(buffer) {
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 70000); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) {
    throw new Error('not a zip file (no end-of-central-directory record)')
  }
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = []
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('corrupt zip central directory')
    }
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    entries.push({ name, method, compressedSize, localOffset })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function readZipEntry(buffer, entry) {
  const nameLength = buffer.readUInt16LE(entry.localOffset + 26)
  const extraLength = buffer.readUInt16LE(entry.localOffset + 28)
  const start = entry.localOffset + 30 + nameLength + extraLength
  const data = buffer.subarray(start, start + entry.compressedSize)
  return entry.method === 0 ? data : inflateRawSync(data)
}

/** Hán Việt as Mazii writes it: upper-case Vietnamese letters (CHÚC, MỤC) and spaces. */
const HAN_VIET = /^[\p{Lu}][\p{Lu}\s'’.()-]*$/u

function build() {
  const zip = readFileSync(zipPath)
  const entries = listZipEntries(zip).filter((entry) => /^term_bank_\d+\.json$/.test(entry.name))
  if (entries.length === 0) {
    throw new Error('no term_bank_*.json in the dictionary zip')
  }

  /**
   * Mazii's glossary has a few English entries among the Vietnamese ones (破 starts with
   * "(in gagaku or noh) middle section of a song"). A sense with an English stop word and no
   * Vietnamese diacritics is dropped rather than shown as a Vietnamese meaning.
   */
  const ENGLISH_WORD = /\b(the|a|an|to|of|or|in|and|with|is|by|for|from|section|middle|one)\b/i
  const VIETNAMESE_MARK = /[\u00c0-\u1ef9]/i
  function looksEnglish(sense) {
    return ENGLISH_WORD.test(sense) && !VIETNAMESE_MARK.test(sense)
  }

  /** The numbered lines after the Hán Việt line: the Vietnamese senses, de-duplicated. */
  function sensesOf(glossary) {
    const text = Array.isArray(glossary) ? glossary.join('\n') : String(glossary ?? '')
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    const senses = []
    for (const line of lines.slice(1)) {
      const sense = line.replace(/^\d+\.\s*/, '').replace(/[\s.]+$/, '').trim()
      if (sense !== '' && !looksEnglish(sense) && !senses.includes(sense)) {
        senses.push(sense)
      }
    }
    return senses.join('; ').replace(/[\t\r\n]/g, ' ')
  }

  /** word -> { reading, han, mean } — one row per word, preferring an entry with a reading. */
  const words = new Map()
  for (const entry of entries) {
    const bank = JSON.parse(readZipEntry(zip, entry).toString('utf8'))
    for (const row of bank) {
      const word = row[0]
      const reading = row[1] ?? ''
      const glossary = row[5]
      const first = Array.isArray(glossary) ? glossary[0] : ''
      if (typeof word !== 'string' || typeof first !== 'string') {
        continue
      }
      const han = first.split('\n', 1)[0].trim()
      if (han === '' || !HAN_VIET.test(han)) {
        continue
      }
      const mean = sensesOf(glossary)
      const previous = words.get(word)
      if (previous === undefined || (previous.reading === '' && reading !== '') || (previous.mean === '' && mean !== '')) {
        words.set(word, { reading, han, mean })
      }
    }
  }
  if (words.size === 0) {
    throw new Error('no Hán Việt entries found in the dictionary')
  }

  const lines = [...words.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([word, value]) => `${word}\t${value.reading}\t${value.han}\t${value.mean}`)
    .join('\n')
  const gz = gzipSync(Buffer.from(lines, 'utf8'), { level: 9 })
  mkdirSync(path.dirname(outPath), { recursive: true })
  writeFileSync(outPath, gz)
  console.log(
    `hanviet: ${words.size} words, ${(gz.length / 1e6).toFixed(2)} MB gzipped -> ${path.relative(repo, outPath)}`,
  )
}

async function ensureZip() {
  if (existsSync(zipPath) && statSync(zipPath).size > 1_000_000 && !force) {
    return
  }
  mkdirSync(cacheDir, { recursive: true })
  console.log(`hanviet: downloading ${DICT_URL}`)
  const response = await fetch(DICT_URL)
  if (!response.ok || response.body === null) {
    throw new Error(`download failed: ${response.status} ${response.statusText}`)
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath))
  console.log(`hanviet: saved ${(statSync(zipPath).size / 1e6).toFixed(2)} MB to ${zipPath}`)
}

await ensureZip()
build()
