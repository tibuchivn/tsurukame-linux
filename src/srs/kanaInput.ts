// Port of ios/TKMKanaInput.m TKMConvertKanaText (Apache-2.0, David Sansome).
// Faithful to the Objective-C implementation: same UTF-16 indexing, same
// longest-match replacement order, same trailing-lowercase trimming.
import { kN, kConsonants, kReplacements } from './kanaTable.js'

const LATIN_SMALL_N = 0x6e

function utf16Units(text: string): number[] {
  const units: number[] = []
  for (let i = 0; i < text.length; i++) {
    units.push(text.charCodeAt(i))
  }
  return units
}

function fromUtf16Units(units: number[]): string {
  return units.map((unit) => String.fromCharCode(unit)).join('')
}

function isLowercaseLetter(code: number): boolean {
  return /^\p{Ll}$/u.test(String.fromCharCode(code))
}

export interface KanaConversion {
  text: string
  /** False when latin letters had to be dropped from the end (not fully converted). */
  convertedAllCharacters: boolean
}

export function convertKanaText(input: string): KanaConversion {
  let convertedAllCharacters = true
  const ret = utf16Units(input)

  let i = 0
  while (i < ret.length) {
    if (i > 0) {
      const current = ret[i]!
      const last = ret[i - 1]!
      if (
        current !== LATIN_SMALL_N &&
        current === last &&
        kConsonants.has(String.fromCharCode(current)) &&
        kConsonants.has(String.fromCharCode(last))
      ) {
        ret.splice(i - 1, 1, ...utf16Units('っ'))
        i += 1
        continue
      }
    }

    // Longest match first, exactly as the original.
    for (let len = 4; len > 0; len--) {
      if (len > i + 1) {
        continue
      }
      const start = i - len + 1
      const slice = fromUtf16Units(ret.slice(start, i + 1))
      const replacement = kReplacements[slice]
      if (replacement !== undefined) {
        ret.splice(start, len, ...utf16Units(replacement))
        i -= len - 1
        break
      }
    }

    i += 1
  }

  // Replace n/m with ん.
  for (let index = 0; index < ret.length; index++) {
    if (kN.has(String.fromCharCode(ret[index]!))) {
      ret.splice(index, 1, ...utf16Units('ん'))
    }
  }

  // Remove anything that isn't kana from the end.
  let tail = ret.length - 1
  while (tail >= 0) {
    if (isLowercaseLetter(ret[tail]!)) {
      ret.splice(tail, 1)
      convertedAllCharacters = false
      tail -= 1
    } else {
      break
    }
  }

  return { text: fromUtf16Units(ret), convertedAllCharacters }
}
