// Live romaji → kana typing for the answer field, ported from the
// `textField:shouldChangeCharactersInRange:replacementString:` delegate in
// ios/TKMKanaInput.m. The server also converts whole answers on submit; this mirrors
// what the iOS app shows while you type (sokuon, ん before a consonant, longest match).
import { kCanFollowN, kConsonants, kN, kReplacements, kVowels } from '../srs/kanaTable.js'

export interface KanaTypingOptions {
  /** iOS `kanaInput.enabled`: only reading questions convert. */
  enabled?: boolean
  /** Katakana output (iOS `alphabet = .katakana`, used with useKatakanaForOnyomi). */
  katakana?: boolean
}

export interface KanaTypingResult {
  /** True when the delegate handled the keystroke (the caller must not insert it). */
  handled: boolean
  text: string
  caret: number
}

const HIRAGANA_TO_KATAKANA_OFFSET = 0x60

/** NSStringTransformHiraganaToKatakana for the kana ranges this table produces. */
export function toKatakana(text: string): string {
  let out = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    // ぁ..ゖ (0x3041..0x3096) and ゝ/ゞ (0x309d..0x309e) map with a fixed offset.
    if ((code >= 0x3041 && code <= 0x3096) || (code >= 0x309d && code <= 0x309e)) {
      out += String.fromCodePoint(code + HIRAGANA_TO_KATAKANA_OFFSET)
    } else {
      out += char
    }
  }
  return out
}

function isUppercase(char: string | undefined): boolean {
  return char !== undefined && /^\p{Lu}$/u.test(char)
}

function lowercase(char: string): string {
  return char.toLowerCase()
}

/**
 * True when a reading answer still holds Latin letters that never became kana — pasted
 * text, an IME mishap, or a half-typed romaji syllable. Those would be sent as-is and
 * graded wrong, so the form refuses to submit until the user checks it.
 *
 * A single trailing `n` (or `N`) is allowed: that is what the field shows while the last
 * ん is still being typed ("n" only turns into ん when the next key arrives).
 */
export function hasUnconvertedLatin(text: string): boolean {
  const withoutTrailingN = text.trimEnd().replace(/n$/i, '')
  return /[A-Za-z]/.test(withoutTrailingN)
}

/**
 * Applies one keystroke: the returned `text` is the field content *after* the keystroke
 * (the letter is already included), so callers can set value and caret in one go.
 *
 * Mirrors the Objective-C delegate:
 *  1. a vowel typed over a selection replaces that selection,
 *  2. a doubled consonant becomes っ,
 *  3. n/m followed by a consonant that cannot follow it becomes ん,
 *  4. otherwise the longest table suffix (up to 4 characters) becomes its kana.
 * Uppercase input (or `katakana: true`) yields katakana, as in the original.
 */
export function applyKanaKeystroke(
  before: { text: string; caret: number; selectionEnd?: number },
  inserted: string,
  options: KanaTypingOptions = {},
): KanaTypingResult {
  const enabled = options.enabled ?? true
  const unchanged: KanaTypingResult = {
    handled: false,
    text: before.text,
    caret: before.caret,
  }
  if (!enabled || inserted.length !== 1) {
    return unchanged
  }

  const selectionEnd = before.selectionEnd ?? before.caret
  const hasSelection = selectionEnd > before.caret

  // 1. A single vowel typed over a selection becomes that vowel's kana.
  if (hasSelection) {
    const lower = lowercase(inserted)
    if (kVowels.has(lower)) {
      const replacement = kReplacements[lower]
      if (replacement === undefined) {
        return unchanged
      }
      const kana = isUppercase(inserted) || options.katakana === true
        ? toKatakana(replacement)
        : replacement
      const text =
        before.text.slice(0, before.caret) + kana + before.text.slice(selectionEnd)
      return { handled: true, text, caret: before.caret + kana.length }
    }
    return unchanged
  }

  const textBefore = before.text.slice(0, before.caret)
  const lastChar = textBefore.slice(-1)

  if (lastChar !== '') {
    const newChar = lowercase(inserted)
    const lastLower = lowercase(lastChar)

    // 2. Sokuon: the same consonant twice.
    if (
      !kN.has(newChar) &&
      newChar === lastLower &&
      kConsonants.has(newChar) &&
      kConsonants.has(lastLower)
    ) {
      const replacement = isUppercase(lastChar) || options.katakana === true ? 'ッ' : 'っ'
      const text =
        before.text.slice(0, before.caret - 1) +
        replacement +
        inserted +
        before.text.slice(before.caret)
      return { handled: true, text, caret: before.caret + 1 }
    }

    // 3. n/m + consonant → ん.
    if (newChar !== 'n' && kN.has(lastLower) && !kCanFollowN.has(newChar)) {
      const replacement = isUppercase(lastChar) || options.katakana === true ? 'ン' : 'ん'
      const text =
        before.text.slice(0, before.caret - 1) +
        replacement +
        inserted +
        before.text.slice(before.caret)
      return { handled: true, text, caret: before.caret + 1 }
    }
  }

  // 4. Longest table match ending at the caret.
  for (let length = 3; length >= 0; length -= 1) {
    if (length > before.caret) {
      continue
    }
    const start = before.caret - length
    const raw = before.text.slice(start, before.caret) + inserted
    const candidate = lowercase(raw)
    const replacement = kReplacements[candidate]
    if (replacement === undefined) {
      continue
    }
    // Uppercase input means katakana, exactly like the Objective-C delegate (which
    // reads the case *before* lowercasing the candidate).
    const kana = isUppercase(raw.charAt(0)) || options.katakana === true
      ? toKatakana(replacement)
      : replacement
    const text = before.text.slice(0, start) + kana + before.text.slice(before.caret)
    return { handled: true, text, caret: start + kana.length }
  }

  return unchanged
}
