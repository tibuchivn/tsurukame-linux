// Live kana typing: cases ported from ios/Tests/TKMKanaInputTest.m plus the sequences a
// user actually types ("kka" → っか). The typed text must also agree with the whole
// answer converter, because that is what the server grades.
import { describe, expect, it } from 'vitest'

import { convertKanaText } from '../src/srs/kanaInput.js'
import { kConsonants, kN, kReplacements } from '../src/srs/kanaTable.js'
import { applyKanaKeystroke, hasUnconvertedLatin, toKatakana } from '../src/ui/kanaTyping.js'

/** Types `input` one character at a time, like a keyboard. */
function type(input: string, options: { katakana?: boolean } = {}): string {
  let text = ''
  let caret = 0
  for (const char of input) {
    const result = applyKanaKeystroke({ text, caret }, char, options)
    if (result.handled) {
      text = result.text
      caret = result.caret
    } else {
      text = text.slice(0, caret) + char + text.slice(caret)
      caret += char.length
    }
  }
  return text
}

describe('kana typing rules', () => {
  it('does nothing when conversion is disabled', () => {
    const result = applyKanaKeystroke({ text: 'かk', caret: 2 }, 'a', { enabled: false })
    expect(result).toMatchObject({ handled: false, text: 'かk', caret: 2 })
  })

  it('replaces a vowel typed over a selection', () => {
    const result = applyKanaKeystroke({ text: 'ka', caret: 0, selectionEnd: 1 }, 'a')
    expect(result).toMatchObject({ handled: true, text: 'あa', caret: 1 })
  })

  it('turns a doubled consonant into っ (all consonants from the original test)', () => {
    for (const consonant of kConsonants) {
      // The original excludes n/m (kN) from the sokuon rule; "mm" goes the ん route.
      if (kN.has(consonant)) {
        continue
      }
      expect(type(`${consonant}${consonant}`)).toBe(`っ${consonant}`)
    }
  })

  it('turns n/m before a consonant into ん', () => {
    for (const nasal of kN) {
      for (const consonant of kConsonants) {
        // "n"/"m" may be followed by vowels, y and n without becoming ん.
        if ('aiueony'.includes(consonant)) {
          continue
        }
        expect(type(`${nasal}${consonant}`)[0]).toBe('ん')
      }
    }
  })

  it('converts every romaji pattern in the table', () => {
    for (const [romaji, kana] of Object.entries(kReplacements)) {
      // "n " needs a space keypress after "n"; the original's test skips it too.
      if (!/^[a-z]+$/.test(romaji)) {
        continue
      }
      expect(type(romaji)).toBe(kana)
    }
  })

  it('uses katakana for uppercase input, like the original', () => {
    expect(type('KA')).toBe('カ')
    expect(type('KK')).toBe('ッK')
    expect(type('NK')).toBe('ンK')
  })

  it('produces ん for a trailing n only when the answer is submitted', () => {
    // Mid-typing the table has no bare "n", so it stays romaji; converting the whole
    // string (what the server grades) turns it into ん.
    expect(type('kan')).toBe('かn')
    expect(convertKanaText(type('kan')).text).toBe('かん')
    // The n-rule fires on the space and the space itself is still inserted.
    expect(type('n ')).toBe('ん ')
  })

  it('honours an explicit katakana alphabet', () => {
    expect(toKatakana('にち')).toBe('ニチ')
    expect(type('nichi', { katakana: true })).toBe('ニチ')
  })
})

describe('typing sequences', () => {
  // [typed romaji, what the field shows while typing, what submission converts it to]
  const cases: Array<[string, string, string]> = [
    ['ka', 'か', 'か'],
    ['kka', 'っか', 'っか'],
    ['nihon', 'にほn', 'にほん'],
    // "nn" is a table entry (ん), so "konnichiha" shows こんいちは; ん before に needs
    // three n's, exactly like the original delegate.
    ['konnichiha', 'こんいちは', 'こんいちは'],
    ['konnnichiha', 'こんにちは', 'こんにちは'],
    ['kan', 'かn', 'かん'],
    ['shashin', 'しゃしn', 'しゃしん'],
    ['gakkou', 'がっこう', 'がっこう'],
    ['tokkyo', 'とっきょ', 'とっきょ'],
    ['ki', 'き', 'き'],
    ['densha', 'でんしゃ', 'でんしゃ'],
  ]

  for (const [romaji, shown, submitted] of cases) {
    it(`types "${romaji}" showing "${shown}"`, () => {
      expect(type(romaji)).toBe(shown)
      expect(convertKanaText(type(romaji)).text).toBe(submitted)
    })
  }

  it('shows the same kana the grader will see once the answer is submitted', () => {
    for (const [romaji, , submitted] of cases) {
      expect(convertKanaText(type(romaji)).text).toBe(submitted)
    }
  })

  it('keeps an incomplete syllable visible as romaji', () => {
    expect(type('k')).toBe('k')
    expect(type('ky')).toBe('ky')
    expect(type('sha')).toBe('しゃ')
  })

  it('converts in the middle of existing kana', () => {
    // "に" + typing "chi" at the end.
    let text = 'に'
    let caret = 1
    for (const char of 'chi') {
      const result = applyKanaKeystroke({ text, caret }, char)
      if (result.handled) {
        text = result.text
        caret = result.caret
      } else {
        text = text.slice(0, caret) + char + text.slice(caret)
        caret += 1
      }
    }
    expect(text).toBe('にち')
  })
})

describe('reading answers with Latin letters', () => {
  it('accepts plain kana, including a trailing ん', () => {
    expect(hasUnconvertedLatin('にち')).toBe(false)
    expect(hasUnconvertedLatin('しゅうり')).toBe(false)
    expect(hasUnconvertedLatin('にちじ')).toBe(false)
    expect(hasUnconvertedLatin('')).toBe(false)
  })

  it('allows a single trailing n (the ん still being typed)', () => {
    expect(hasUnconvertedLatin('にちn')).toBe(false)
    expect(hasUnconvertedLatin('にちn  ')).toBe(false)
    expect(hasUnconvertedLatin('にちN')).toBe(false)
  })

  it('flags Latin anywhere else — pasted romaji, half-typed syllables', () => {
    expect(hasUnconvertedLatin('nichi')).toBe(true)
    expect(hasUnconvertedLatin('にちnichi')).toBe(true)
    expect(hasUnconvertedLatin('にちni')).toBe(true)
    expect(hasUnconvertedLatin('ka')).toBe(true)
    // Only one trailing n is excused, not two.
    expect(hasUnconvertedLatin('にちnn')).toBe(true)
  })
})
