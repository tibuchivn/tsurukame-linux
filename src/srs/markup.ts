// Port of ios/WaniKaniAPI/Sources/WaniKaniAPI/MarkupFormatter.swift
// (Apache-2.0, David Sansome), pinned by the `markup` cases in the golden corpus.
//
// Two quirks of the original are reproduced on purpose:
//  1. it trims the string but runs the regex over the *untrimmed* text limited to
//     the trimmed UTF-16 length, then substrings the trimmed string with those
//     offsets (which shifts text when leading whitespace was trimmed);
//  2. an unknown tag is only logged, and an unbalanced closing tag is ignored.

export type MarkupFormat =
  | 'radical'
  | 'kanji'
  | 'japanese'
  | 'reading'
  | 'vocabulary'
  | 'italic'
  | 'bold'
  | 'link'

export interface FormattedSegment {
  text: string
  formats: MarkupFormat[]
  linkUrl?: string
}

const TAG_SOURCE =
  String.raw`([^\[<]*)(?:[\[<](\/?(?:vocabulary|reading|ja|jp|kanji|radical|b|em|i|strong|kan|a))(?: href="([^"]+)")?[\]>])`

const WHITESPACE_AND_NEWLINES = /^[\p{White_Space}]+|[\p{White_Space}]+$/gu

/** Foundation's `.whitespacesAndNewlines` trimming. */
export function trimWhitespaceAndNewlines(text: string): string {
  return text.replace(WHITESPACE_AND_NEWLINES, '')
}

function formatForTag(tag: string): MarkupFormat | null {
  switch (tag) {
    case 'radical':
      return 'radical'
    case 'ja':
    case 'jp':
      return 'japanese'
    case 'reading':
      return 'reading'
    case 'vocabulary':
      return 'vocabulary'
    case 'i':
      return 'italic'
    case 'kanji':
    case 'kan':
      return 'kanji'
    case 'b':
    case 'em':
    case 'strong':
      return 'bold'
    case 'a':
      return 'link'
    default:
      return null
  }
}

export function parseFormattedText(text: string | null | undefined): FormattedSegment[] {
  const segments: FormattedSegment[] = []
  if (text === null || text === undefined) {
    return segments
  }

  const trimmed = trimWhitespaceAndNewlines(text)
  const haystack = text.slice(0, trimmed.length)
  const scanner = new RegExp(TAG_SOURCE, 'gi')
  const anchored = new RegExp('^' + TAG_SOURCE, 'di')

  const formatStack: MarkupFormat[] = []
  const linkUrlStack: string[] = []
  let lastIndex = 0

  let match: RegExpExecArray | null
  while ((match = scanner.exec(haystack)) !== null) {
    const matchStart = match.index
    lastIndex = matchStart + match[0].length

    // The original builds NSRanges from the untrimmed match and then substrings
    // the trimmed string with them. Reproduce that offset arithmetic exactly:
    // re-parse the matched slice to get group offsets, then index into `trimmed`.
    const parsed = anchored.exec(match[0])
    if (parsed === null || parsed.indices === undefined) {
      continue
    }
    const slice = (range: [number, number] | undefined): string =>
      range === undefined ? '' : trimmed.slice(matchStart + range[0], matchStart + range[1])

    const segmentText = slice(parsed.indices[1])
    const nextTag = slice(parsed.indices[2])
    const hrefRange = parsed.indices[3]

    if (segmentText.length > 0) {
      const segment: FormattedSegment = { text: segmentText, formats: [...formatStack] }
      const linkUrl = linkUrlStack.at(-1)
      if (linkUrl !== undefined) {
        segment.linkUrl = linkUrl
      }
      segments.push(segment)
    }

    if (nextTag.startsWith('/')) {
      const popped = formatStack.pop()
      if (popped === 'link') {
        linkUrlStack.pop()
      }
      continue
    }

    const format = formatForTag(nextTag.toLowerCase())
    if (format === null) {
      continue
    }
    formatStack.push(format)
    if (format === 'link') {
      linkUrlStack.push(hrefRange === undefined ? '' : slice(hrefRange))
    }
  }

  if (lastIndex !== trimmed.length) {
    segments.push({ text: trimmed.slice(lastIndex), formats: [...formatStack] })
  }

  return segments
}
