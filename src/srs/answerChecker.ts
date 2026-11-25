// Port of ios/AnswerChecker.swift (Apache-2.0, David Sansome), pinned by
// oracle/fixtures/answer_checker.golden.jsonl which is generated from the
// original Swift code running on Linux.
import { convertKanaText } from './kanaInput.js'
import { levenshteinDistance } from './levenshtein.js'
import type {
  AnswerKind,
  AnswerResult,
  StudyMaterials,
  Subject,
  SubjectSource,
  TaskType,
  Utf16Range,
} from './types.js'

const KANA_START = 0x3040
const KANA_END = 0x3100
const HIRAGANA_END = 0x309d

const JAPANESE_EXTRA_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x3400, 0x4dc0],
  [0x4e00, 0xa000],
  [0xf900, 0xfb00],
  [0xff66, 0xffa0],
]

function isKana(codePoint: number): boolean {
  return codePoint >= KANA_START && codePoint < KANA_END
}

function isHiragana(codePoint: number): boolean {
  return codePoint >= KANA_START && codePoint < HIRAGANA_END
}

function isJapanese(codePoint: number): boolean {
  if (isKana(codePoint)) {
    return true
  }
  return JAPANESE_EXTRA_RANGES.some(([start, end]) => codePoint >= start && codePoint < end)
}

/** Swift's `String.count` — grapheme clusters, not UTF-16 units. */
function graphemeCount(text: string): number {
  return [...text].length
}

function codePoints(text: string): number[] {
  return [...text].map((char) => char.codePointAt(0)!)
}

/**
 * The original enumerates `unicodeScalars` and then reuses that scalar index as
 * an NSRange location, so ranges are scalar-relative (a bug for astral input that
 * this port reproduces deliberately).
 */
function findCharacterRanges(
  text: string,
  predicate: (codePoint: number) => boolean,
): Utf16Range[] {
  const ranges: Utf16Range[] = []
  let start: number | null = null
  let length = 0
  let index = 0

  for (const char of text) {
    const codePoint = char.codePointAt(0)!
    if (predicate(codePoint)) {
      if (start === null) {
        start = index
      }
      length += 1
    } else if (start !== null) {
      ranges.push({ location: start, length })
      start = null
      length = 0
    }
    index += 1
  }

  if (start !== null) {
    ranges.push({ location: start, length })
  }

  return ranges
}

export function convertKatakanaToHiragana(text: string): string {
  // StringTransform.hiraganaToKatakana munges long-dashes, so the original
  // handles every "ー" separately.
  const dash = text.indexOf('ー')
  if (dash !== -1) {
    return (
      convertKatakanaToHiragana(text.slice(0, dash)) +
      'ー' +
      convertKatakanaToHiragana(text.slice(dash + 1))
    )
  }

  let out = ''
  for (const char of text) {
    const codePoint = char.codePointAt(0)!
    if (
      (codePoint >= 0x30a1 && codePoint <= 0x30f6) ||
      (codePoint >= 0x30fd && codePoint <= 0x30fe)
    ) {
      out += String.fromCodePoint(codePoint - 0x60)
    } else {
      out += char
    }
  }
  return out
}

// Foundation's CharacterSet.whitespaces: tab plus the Zs category, and NOT newlines.
const LEADING_WHITESPACE = /^[\t\p{Zs}]+/u
const TRAILING_WHITESPACE = /[\t\p{Zs}]+$/u

export function normalizedString(text: string, taskType: TaskType): string {
  let s = text
    .replace(LEADING_WHITESPACE, '')
    .replace(TRAILING_WHITESPACE, '')
    .toLowerCase()
    .split('-')
    .join(' ')
    .split('.')
    .join('')
    .split("'")
    .join('')
    .split('/')
    .join('')

  if (taskType === 'reading') {
    s = s.split('n').join('ん')
    // Gboard Godan layout writes U+FF4E.
    s = s.split('ｎ').join('ん')
    s = s.split(' ').join('')
  }

  return s
}

function distanceTolerance(answer: string): number {
  const count = graphemeCount(answer)
  if (count <= 3) {
    return 0
  }
  if (count <= 5) {
    return 1
  }
  if (count <= 7) {
    return 2
  }
  return Math.trunc(2 + 1 * Math.floor(count / 7))
}

function mismatchingOkuriganaRange(
  answer: readonly number[],
  japanese: readonly number[],
): Utf16Range | null {
  let mismatchingRangeBegin: number | null = null
  let mismatchingRangeEnd: number | null = null

  const pairs = Math.min(japanese.length, answer.length)
  for (let index = 0; index < pairs; index++) {
    const japaneseChar = japanese[index]!
    if (!isHiragana(japaneseChar)) {
      break
    }
    if (japaneseChar !== answer[index]) {
      mismatchingRangeBegin = Math.min(index, mismatchingRangeBegin ?? index)
      mismatchingRangeEnd = Math.max(index, mismatchingRangeEnd ?? index)
    }
  }

  if (mismatchingRangeBegin !== null && mismatchingRangeEnd !== null) {
    return {
      location: mismatchingRangeBegin,
      length: mismatchingRangeEnd - mismatchingRangeBegin + 1,
    }
  }
  return null
}

function mismatchingOkurigana(answer: string, japanese: string): Utf16Range[] {
  const answerScalars = codePoints(answer)
  const japaneseScalars = codePoints(japanese)
  if (answerScalars.length < japaneseScalars.length) {
    return []
  }

  const ranges: Utf16Range[] = []

  const prefixRange = mismatchingOkuriganaRange(answerScalars, japaneseScalars)
  if (prefixRange !== null) {
    ranges.push(prefixRange)
  }

  const suffixRange = mismatchingOkuriganaRange(
    [...answerScalars].reverse(),
    [...japaneseScalars].reverse(),
  )
  if (suffixRange !== null) {
    // The original uses the grapheme count of the forward string here.
    ranges.push({
      location: graphemeCount(answer) - suffixRange.location - suffixRange.length,
      length: suffixRange.length,
    })
  }

  return ranges
}

function result(kind: AnswerKind): AnswerResult {
  return { result: kind, ranges: [] }
}

export function checkAnswer(
  answer: string,
  subject: Subject,
  studyMaterials: StudyMaterials | undefined,
  taskType: TaskType,
  source: SubjectSource,
): AnswerResult {
  if (taskType === 'reading') {
    const hiraganaText = convertKatakanaToHiragana(answer)

    const nonKanaRanges = findCharacterRanges(answer, (codePoint) => !isKana(codePoint))
    if (nonKanaRanges.length > 0) {
      return { result: 'contains_invalid_characters', ranges: nonKanaRanges }
    }

    for (const reading of subject.primaryReadings ?? []) {
      if (reading === hiraganaText) {
        return result('precise')
      }
      // Some katakana kanji subjects like ページ only have one primary katakana reading.
      if (convertKatakanaToHiragana(reading) === hiraganaText) {
        return result('precise')
      }
    }

    for (const reading of subject.alternateReadings ?? []) {
      if (reading === hiraganaText) {
        return result(subject.hasKanji ? 'other_kanji_reading' : 'precise')
      }
    }

    const componentIds = subject.componentSubjectIds ?? []
    if (subject.hasVocabulary && graphemeCount(subject.japanese) === 1 && componentIds.length === 1) {
      // Single-kanji vocabulary: the kanji's own reading is also "close enough".
      const kanji = source.getSubject(componentIds[0]!)
      if (kanji !== undefined) {
        const nested = checkAnswer(answer, kanji, undefined, taskType, source)
        if (nested.result === 'precise') {
          return result('other_kanji_reading')
        }
      }
    }

    if (subject.hasVocabulary) {
      const ranges = mismatchingOkurigana(answer, subject.japanese)
      if (ranges.length > 0) {
        return { result: 'mismatching_okurigana', ranges }
      }
    }

    return result('incorrect')
  }

  const japaneseRanges = findCharacterRanges(answer, isJapanese)
  if (japaneseRanges.length > 0) {
    return { result: 'contains_invalid_characters', ranges: japaneseRanges }
  }

  const meanings = subject.meanings ?? []

  // Blacklisted meanings are wrong even when they match exactly.
  for (const meaning of meanings) {
    if (meaning.type === 'blacklist' && normalizedString(meaning.meaning, taskType) === answer) {
      return result('incorrect')
    }
  }

  const meaningTexts: string[] = []
  if (studyMaterials !== undefined) {
    meaningTexts.push(...(studyMaterials.meaningSynonyms ?? []))
  }
  for (const meaning of meanings) {
    if (meaning.type !== 'blacklist') {
      meaningTexts.push(meaning.meaning)
    }
  }

  for (const meaning of meaningTexts) {
    if (normalizedString(meaning, taskType) === answer) {
      return result('precise')
    }
  }

  for (const meaning of meaningTexts) {
    const meaningText = normalizedString(meaning, taskType)
    const distance = levenshteinDistance(meaningText, answer)
    if (distance <= distanceTolerance(meaningText)) {
      return result('imprecise')
    }
  }

  // A kana/romaji answer where a meaning was expected.
  const kanaText = convertKanaText(answer).text
  const nested = checkAnswer(kanaText, subject, studyMaterials, 'reading', source)
  if (nested.result === 'precise' || nested.result === 'imprecise') {
    return result('is_reading_but_want_meaning')
  }
  if (nested.result === 'other_kanji_reading') {
    return result('other_kanji_reading')
  }

  return result('incorrect')
}
