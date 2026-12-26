// Fixture data for `--demo` runs of the sidecar: real WaniKani v2 response shapes,
// so the whole pipeline (parse → queue rules → dashboard) runs on canned bytes.
import type {
  AssignmentResource,
  SubjectResource,
  UserWire,
} from '../api/types.js'

/** `data_updated_at` of the demo catalogue pages. */
const CATALOG_UPDATED_AT = '2026-11-20T00:00:00.000000Z'

function subject(
  id: number,
  object: SubjectResource['object'],
  data: Partial<SubjectResource['data']>,
): SubjectResource {
  return {
    id,
    object,
    url: `https://api.wanikani.com/v2/subjects/${id}`,
    data_updated_at: CATALOG_UPDATED_AT,
    data: {
      characters: null,
      created_at: '2012-02-27T19:55:19.000000Z',
      document_url: '',
      lesson_position: 1,
      level: 1,
      meanings: [],
      slug: '',
      spaced_repetition_system_id: 1,
      ...data,
    } as SubjectResource['data'],
  }
}

export const DEMO_USER: UserWire = {
  username: 'demo',
  level: 12,
  profile_url: 'https://www.wanikani.com/users/demo',
  started_at: '2025-01-01T00:00:00.000000Z',
  current_vacation_started_at: null,
  subscription: { active: true, max_level_granted: 60, period_ends_at: null },
}

export const DEMO_SUBJECTS: SubjectResource[] = [
  subject(440, 'kanji', {
    characters: '日',
    level: 1,
    slug: 'sun',
    meanings: [
      { meaning: 'Sun', primary: true, accepted_answer: true },
      { meaning: 'Day', primary: false, accepted_answer: true },
    ],
    readings: [
      { reading: 'にち', primary: true, accepted_answer: true, type: 'onyomi' },
      { reading: 'ひ', primary: false, accepted_answer: true, type: 'kunyomi' },
    ],
    component_subject_ids: [],
    amalgamation_subject_ids: [2467],
    meaning_mnemonic: 'The sun is a day.',
  }),
  subject(2460, 'kanji', {
    characters: '山',
    level: 2,
    slug: 'mountain',
    meanings: [{ meaning: 'Mountain', primary: true, accepted_answer: true }],
    readings: [
      { reading: 'さん', primary: true, accepted_answer: true, type: 'onyomi' },
      { reading: 'やま', primary: false, accepted_answer: true, type: 'kunyomi' },
    ],
    component_subject_ids: [],
  }),
  subject(2467, 'vocabulary', {
    characters: '食べる',
    level: 4,
    slug: 'to-eat',
    meanings: [{ meaning: 'To Eat', primary: true, accepted_answer: true }],
    readings: [{ reading: 'たべる', primary: true, accepted_answer: true }],
    component_subject_ids: [440],
    parts_of_speech: ['godan verb'],
  }),
  subject(4400, 'vocabulary', {
    characters: 'ページ',
    level: 3,
    slug: 'page',
    meanings: [{ meaning: 'Page', primary: true, accepted_answer: true }],
    readings: [{ reading: 'ページ', primary: true, accepted_answer: true }],
    component_subject_ids: [],
  }),
  subject(100, 'radical', {
    characters: null,
    level: 6,
    slug: 'ground',
    meanings: [{ meaning: 'Ground', primary: true, accepted_answer: true }],
    character_images: [
      {
        url: 'https://cdn.wanikani.com/images/radicals/ground.svg',
        content_type: 'image/svg+xml',
        metadata: { inline_styles: true },
      },
    ],
  }),
  subject(9000, 'vocabulary', {
    characters: 'お茶',
    level: 8,
    slug: 'tea',
    meanings: [{ meaning: 'Tea', primary: true, accepted_answer: true }],
    readings: [{ reading: 'おちゃ', primary: true, accepted_answer: true }],
    component_subject_ids: [],
  }),
]

function assignment(
  id: number,
  subjectId: number,
  subjectType: AssignmentResource['data']['subject_type'],
  srsStage: number,
  extra: Partial<AssignmentResource['data']> = {},
): AssignmentResource {
  return {
    id,
    object: 'assignment',
    url: `https://api.wanikani.com/v2/assignments/${id}`,
    data_updated_at: CATALOG_UPDATED_AT,
    data: {
      subject_id: subjectId,
      subject_type: subjectType,
      srs_stage: srsStage,
      unlocked_at: '2026-01-01T00:00:00.000000Z',
      started_at: '2026-01-02T00:00:00.000000Z',
      passed_at: null,
      burned_at: null,
      available_at: null,
      hidden: false,
      ...extra,
    },
  }
}

/**
 * Demo timestamps are relative to "now": with fixed dates the demo queue silently
 * changes as the calendar moves (a January `available_at` turns from upcoming to overdue
 * and tests that pin the due count start failing).
 */
const DAY_SECONDS = 86_400
const isoFromNow = (offsetSeconds: number): string =>
  new Date((Math.floor(Date.now() / 1000) + offsetSeconds) * 1000).toISOString()

/** Already overdue, so the demo queue has reviews due now. */
const OVERDUE_AT = isoFromNow(-7 * DAY_SECONDS)
/** Due later, so the forecast chart has a second bar. */
const UPCOMING_AT = isoFromNow(5 * DAY_SECONDS)

export const DEMO_ASSIGNMENTS: AssignmentResource[] = [
  assignment(1, 440, 'kanji', 7, { passed_at: '2026-03-01T00:00:00.000000Z', available_at: OVERDUE_AT }),
  assignment(2, 2460, 'kanji', 5, { passed_at: '2026-04-01T00:00:00.000000Z', available_at: OVERDUE_AT }),
  assignment(3, 2467, 'vocabulary', 3, { available_at: OVERDUE_AT }),
  assignment(4, 4400, 'vocabulary', 1, { available_at: OVERDUE_AT }),
  assignment(5, 100, 'radical', 4, { available_at: UPCOMING_AT }),
  assignment(6, 9000, 'vocabulary', 9, {
    passed_at: '2026-05-01T00:00:00.000000Z',
    burned_at: '2026-09-01T00:00:00.000000Z',
    available_at: OVERDUE_AT,
  }),
  // Lesson-ready: unlocked but never started.
  assignment(7, 2460, 'kanji', 0, { started_at: null, available_at: null }),
]
