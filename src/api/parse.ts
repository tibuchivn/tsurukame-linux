// Mapping from WaniKani API v2 JSON to the domain types, mirroring
// ios/WaniKaniAPI/Sources/WaniKaniAPI/Subject.swift (`toProto`) and the
// AssignmentData/UserData `toProto` functions in APIClient.swift.
import type { Meaning, Reading, Subject, Utf16Range } from '../srs/types.js'
import type {
  AssignmentResource,
  SubjectObjectType,
  SubjectResource,
  SubjectWire,
  UserWire,
} from './types.js'

/** API subject type → the three types the app (and its queues) cares about. */
export function subjectTypeOf(subject: { objectType: string }): 'radical' | 'kanji' | 'vocabulary' {
  return subject.objectType === 'kana_vocabulary'
    ? 'vocabulary'
    : (subject.objectType as 'radical' | 'kanji' | 'vocabulary')
}

export interface Assignment {
  id: number
  subjectId: number
  subjectType: 'radical' | 'kanji' | 'vocabulary'
  srsStageNumber: number
  /** Filled in by the caller from the local subject cache, exactly like `subjectLevelGetter`. */
  level: number
  availableAt?: number
  startedAt?: number
  passedAt?: number
  burnedAt?: number
  isKanaOnlyVocab: boolean
}

export interface User {
  username: string
  level: number
  profileUrl: string
  maxLevelGrantedBySubscription: number
  subscribed: boolean
  subscriptionEndsAt?: number
  startedAt?: number
  vacationStartedAt?: number
}

export interface StudyMaterial {
  id: number
  subjectId: number
  meaningNote?: string
  readingNote?: string
  meaningSynonyms: string[]
  hidden: boolean
}

/** ISO-8601 → epoch seconds, or undefined when the field is absent/null. */
export function toEpochSeconds(iso: string | null | undefined): number | undefined {
  if (iso === null || iso === undefined || iso === '') {
    return undefined
  }
  const millis = Date.parse(iso)
  if (Number.isNaN(millis)) {
    return undefined
  }
  return Math.trunc(millis / 1000)
}

export interface ParsedSubject extends Subject {
  id: number
  objectType: SubjectObjectType
  level: number
  slug: string
  documentUrl: string
  /** Every reading, including alternates, with the protobuf-ish flags preserved. */
  readings: Array<Reading & { isPrimary: boolean; type?: 'onyomi' | 'kunyomi' | 'nanori' }>
  amalgamationSubjectIds: number[]
  characterImageUrl?: string
  meaningMnemonic?: string
  readingMnemonic?: string
  meaningHint?: string
  readingHint?: string
  contextSentences: { en: string; ja: string }[]
  partsOfSpeech: string[]
  audioUrls: Array<{ url: string; voiceActorId?: number; gender?: string }>
  ranges?: Utf16Range[]
}

function convertMeanings(wire: SubjectWire): Meaning[] {
  const meanings: Meaning[] = []
  for (const meaning of wire.meanings ?? []) {
    meanings.push({ meaning: meaning.meaning, type: meaning.primary ? 'primary' : 'secondary' })
  }
  for (const auxiliary of wire.auxiliary_meanings ?? []) {
    if (auxiliary.type === 'blacklist') {
      meanings.push({ meaning: auxiliary.meaning, type: 'blacklist' })
    } else if (auxiliary.type === 'whitelist') {
      meanings.push({ meaning: auxiliary.meaning, type: 'whitelist' })
    }
    // Unknown auxiliary types are dropped, like the original (it only logs).
  }
  return meanings
}

function convertReadings(wire: SubjectWire): ParsedSubject['readings'] {
  const readings: ParsedSubject['readings'] = []
  for (const reading of wire.readings ?? []) {
    if (reading.reading === 'None') {
      continue
    }
    let type: 'onyomi' | 'kunyomi' | 'nanori' | undefined
    if (reading.type === 'onyomi' || reading.type === 'kunyomi' || reading.type === 'nanori') {
      type = reading.type
    } else if (reading.type !== null && reading.type !== undefined) {
      // Unknown reading type: the original skips the whole reading.
      continue
    }
    readings.push({ reading: reading.reading, isPrimary: reading.primary, type })
  }
  return readings
}

function bestCharacterImageUrl(wire: SubjectWire): string | undefined {
  const images = wire.character_images ?? []
  // Prefer an SVG that carries its own inline styles, then any SVG, then anything.
  const withInlineStyles = images.find(
    (image) => image.content_type === 'image/svg+xml' && image.metadata.inline_styles === true,
  )
  if (withInlineStyles !== undefined) {
    return withInlineStyles.url
  }
  const svg = images.find((image) => image.content_type === 'image/svg+xml')
  if (svg !== undefined) {
    return svg.url
  }
  return images[0]?.url
}

export function parseSubject(resource: SubjectResource): ParsedSubject {
  const wire = resource.data
  const objectType = resource.object
  const meanings = convertMeanings(wire)
  const isReadingSubject = objectType === 'kanji' || objectType === 'vocabulary' || objectType === 'kana_vocabulary'
  const readings = isReadingSubject ? convertReadings(wire) : []

  const primary = readings.filter((reading) => reading.isPrimary).map(({ reading }) => reading)
  const alternate = readings.filter((reading) => !reading.isPrimary).map(({ reading }) => reading)

  const hasKanji = objectType === 'kanji'
  const hasVocabulary = objectType === 'vocabulary' || objectType === 'kana_vocabulary'
  const japanese = wire.characters ?? ''

  return {
    id: resource.id,
    objectType,
    level: wire.level,
    slug: wire.slug,
    documentUrl: wire.document_url,
    japanese,
    hasKanji,
    hasVocabulary,
    componentSubjectIds: wire.component_subject_ids ?? [],
    amalgamationSubjectIds: wire.amalgamation_subject_ids ?? [],
    meanings,
    readings,
    primaryReadings: primary,
    alternateReadings: alternate,
    characterImageUrl:
      objectType === 'radical' && japanese.length === 0 ? bestCharacterImageUrl(wire) : undefined,
    meaningMnemonic: wire.meaning_mnemonic ?? undefined,
    readingMnemonic: wire.reading_mnemonic ?? undefined,
    meaningHint: wire.meaning_hint ?? undefined,
    readingHint: wire.reading_hint ?? undefined,
    contextSentences: (wire.context_sentences ?? []).map((sentence) => ({
      en: sentence.en,
      ja: sentence.ja,
    })),
    partsOfSpeech: wire.parts_of_speech ?? [],
    audioUrls: (wire.pronunciation_audios ?? []).map((audio) => ({
      url: audio.url,
      voiceActorId: audio.metadata.voice_actor_id ?? undefined,
      gender: audio.metadata.gender ?? undefined,
    })),
  }
}

export function parseAssignment(resource: AssignmentResource): Assignment | undefined {
  const wire = resource.data
  let subjectType: Assignment['subjectType']
  switch (wire.subject_type) {
    case 'radical':
      subjectType = 'radical'
      break
    case 'kanji':
      subjectType = 'kanji'
      break
    case 'vocabulary':
    case 'kana_vocabulary':
      subjectType = 'vocabulary'
      break
    default:
      return undefined
  }

  return {
    id: resource.id,
    subjectId: wire.subject_id,
    subjectType,
    srsStageNumber: wire.srs_stage,
    level: 0,
    availableAt: toEpochSeconds(wire.available_at),
    startedAt: toEpochSeconds(wire.started_at),
    passedAt: toEpochSeconds(wire.passed_at),
    burnedAt: toEpochSeconds(wire.burned_at),
    isKanaOnlyVocab: wire.subject_type === 'kana_vocabulary',
  }
}

export function parseUser(wire: UserWire): User {
  return {
    username: wire.username,
    level: wire.level,
    profileUrl: wire.profile_url,
    maxLevelGrantedBySubscription: wire.subscription.max_level_granted,
    subscribed: wire.subscription.active,
    subscriptionEndsAt: toEpochSeconds(wire.subscription.period_ends_at),
    startedAt: toEpochSeconds(wire.started_at),
    vacationStartedAt: toEpochSeconds(wire.current_vacation_started_at),
  }
}
