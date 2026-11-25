// WaniKani API v2 wire shapes, mirroring the Codable structs in
// ios/WaniKaniAPI/Sources/WaniKaniAPI/{APIClient,Subject}.swift.
// Dates arrive as ISO-8601 strings; the original converts them to Int32 epoch
// seconds when building protobufs, and so does this port.

export interface PaginatedResponse<T> {
  object: 'collection'
  url: string
  pages: {
    per_page: number
    next_url: string | null
    previous_url: string | null
  } | null
  total_count: number
  data_updated_at: string | null
  data: T[]
}

export interface SingleResponse<T> {
  object: string
  url: string
  data_updated_at: string | null
  data: T
}

export interface SubjectCharacterImage {
  url: string
  content_type: string
  metadata: {
    inline_styles?: boolean | null
    color?: string | null
    dimensions?: string | null
    style_name?: string | null
  }
}

export interface SubjectMeaningWire {
  meaning: string
  primary: boolean
  accepted_answer: boolean
}

export interface SubjectAuxiliaryMeaningWire {
  meaning: string
  type: string
}

export interface SubjectReadingWire {
  reading: string
  primary: boolean
  accepted_answer: boolean
  type?: string | null
}

export interface SubjectContextSentenceWire {
  en: string
  ja: string
}

export interface SubjectAudioWire {
  url: string
  content_type: string
  metadata: {
    gender?: string | null
    source_id?: number | null
    pronounciation?: string | null
    voice_actor_id?: number | null
    voice_actor_name?: string | null
    voice_description?: string | null
  }
}

export type SubjectObjectType = 'radical' | 'kanji' | 'vocabulary' | 'kana_vocabulary'

/** `data` payload of one /subjects item. */
export interface SubjectWire {
  auxiliary_meanings?: SubjectAuxiliaryMeaningWire[] | null
  characters?: string | null
  created_at: string
  document_url: string
  hidden_at?: string | null
  lesson_position: number
  level: number
  meanings: SubjectMeaningWire[]
  slug: string
  spaced_repetition_system_id: number

  meaning_mnemonic?: string | null
  reading_mnemonic?: string | null
  meaning_hint?: string | null
  reading_hint?: string | null

  amalgamation_subject_ids?: number[] | null
  character_images?: SubjectCharacterImage[] | null
  component_subject_ids?: number[] | null
  readings?: SubjectReadingWire[] | null
  visually_similar_subject_ids?: number[] | null
  context_sentences?: SubjectContextSentenceWire[] | null
  parts_of_speech?: string[] | null
  pronunciation_audios?: SubjectAudioWire[] | null
}

export interface SubjectResource {
  id: number
  object: SubjectObjectType
  url: string
  data_updated_at: string | null
  data: SubjectWire
}

export interface AssignmentWire {
  subject_id: number
  subject_type: SubjectObjectType
  srs_stage: number
  unlocked_at?: string | null
  started_at?: string | null
  passed_at?: string | null
  burned_at?: string | null
  available_at?: string | null
  hidden?: boolean
}

export interface AssignmentResource {
  id: number
  object: 'assignment'
  url: string
  data_updated_at: string | null
  data: AssignmentWire
}

export interface StudyMaterialWire {
  subject_id: number
  meaning_note?: string | null
  reading_note?: string | null
  meaning_synonyms?: string[] | null
  hidden?: boolean
}

export interface StudyMaterialResource {
  id: number
  object: 'study_material'
  url: string
  data_updated_at: string | null
  data: StudyMaterialWire
}

export interface UserWire {
  username: string
  level: number
  profile_url: string
  started_at?: string | null
  current_vacation_started_at?: string | null
  subscription: {
    active: boolean
    max_level_granted: number
    period_ends_at?: string | null
  }
}
