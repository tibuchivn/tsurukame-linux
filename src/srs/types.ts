// Types shared by the ported SRS/answer logic.
// Field names follow the original WaniKaniAPI protobuf types so the ported code
// reads the same as the Swift it came from.

export interface Meaning {
  meaning: string
  /** "blacklist" meanings are accepted as *incorrect* answers. */
  type?: 'blacklist' | 'primary' | 'secondary' | 'auxiliary' | 'whitelist'
}

export interface Reading {
  reading: string
}

export interface Subject {
  japanese: string
  componentSubjectIds?: number[]
  hasKanji?: boolean
  hasVocabulary?: boolean
  primaryReadings?: string[]
  alternateReadings?: string[]
  meanings?: Meaning[]
}

export interface StudyMaterials {
  meaningSynonyms?: string[]
}

export interface Utf16Range {
  location: number
  length: number
}

export type TaskType = 'reading' | 'meaning'

export type AnswerKind =
  | 'precise'
  | 'imprecise'
  | 'other_kanji_reading'
  | 'mismatching_okurigana'
  | 'contains_invalid_characters'
  | 'is_reading_but_want_meaning'
  | 'incorrect'

export interface AnswerResult {
  result: AnswerKind
  ranges: Utf16Range[]
}

/** Subject lookup used by the single-kanji vocabulary reading fallback. */
export interface SubjectSource {
  getSubject(id: number): Subject | undefined
}
