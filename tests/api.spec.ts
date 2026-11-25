// Client behaviour tests against a mocked fetch — no network, no token.
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_BASE_URL,
  WaniKaniApiError,
  WaniKaniClient,
} from '../src/api/client.js'
import { parseSubject } from '../src/api/parse.js'
import type { SubjectResource } from '../src/api/types.js'

interface RecordedRequest {
  url: string
  headers: Record<string, string>
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Serves queued bodies in order and records every request. */
function mockFetch(bodies: Array<unknown | Response>) {
  const requests: RecordedRequest[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    requests.push({ url, headers: { ...(init?.headers as Record<string, string>) } })
    const next = bodies.shift()
    if (next instanceof Response) {
      return next
    }
    return jsonResponse(next)
  }) as unknown as typeof fetch
  return { fetchImpl, requests }
}

const KANJI_RESOURCE: SubjectResource = {
  id: 440,
  object: 'kanji',
  url: 'https://api.wanikani.com/v2/subjects/440',
  data_updated_at: '2026-01-01T00:00:00.000000Z',
  data: {
    characters: '日',
    created_at: '2012-02-27T19:55:19.000000Z',
    document_url: 'https://www.wanikani.com/kanji/%E6%97%A5',
    lesson_position: 1,
    level: 1,
    meanings: [
      { meaning: 'Sun', primary: true, accepted_answer: true },
      { meaning: 'Day', primary: false, accepted_answer: true },
    ],
    auxiliary_meanings: [
      { meaning: 'Days', type: 'whitelist' },
      { meaning: 'Sunday', type: 'blacklist' },
      { meaning: 'sunshine', type: 'weird-type-should-be-dropped' },
    ],
    readings: [
      { reading: 'にち', primary: true, accepted_answer: true, type: 'onyomi' },
      { reading: 'ひ', primary: false, accepted_answer: true, type: 'kunyomi' },
      { reading: 'None', primary: false, accepted_answer: false, type: 'nanori' },
      { reading: 'び', primary: false, accepted_answer: true, type: 'unknown-type' },
    ],
    component_subject_ids: [1, 2],
    amalgamation_subject_ids: [100, 101],
    meaning_mnemonic: 'The sun is a day.',
    reading_mnemonic: 'にち sounds like "neech".',
    slug: 'sun',
    spaced_repetition_system_id: 2,
  } as SubjectResource['data'],
}

describe('WaniKaniClient', () => {
  it('sends the original auth header and the subjects query', async () => {
    const { fetchImpl, requests } = mockFetch([
      { object: 'collection', url: '', pages: { per_page: 1000, next_url: null, previous_url: null },
        total_count: 0, data_updated_at: null, data: [] },
    ])
    const client = new WaniKaniClient({ token: 'abc123', fetchImpl })

    await client.subjects()

    expect(requests).toHaveLength(1)
    expect(requests[0]!.headers.Authorization).toBe('Token token=abc123')
    expect(requests[0]!.url).toBe(`${DEFAULT_BASE_URL}/subjects?hidden=false`)
  })

  it('supports Bearer when asked', async () => {
    const { fetchImpl, requests } = mockFetch([
      { object: 'collection', url: '', pages: null, total_count: 0, data_updated_at: null, data: [] },
    ])
    const client = new WaniKaniClient({ token: 'abc123', fetchImpl, authScheme: 'bearer' })
    await client.subjects()
    expect(requests[0]!.headers.Authorization).toBe('Bearer abc123')
  })

  it('follows pages.next_url and keeps the newest data_updated_at', async () => {
    const page1 = {
      object: 'collection',
      url: 'page1',
      pages: { per_page: 2, next_url: 'https://api.wanikani.com/v2/subjects?page=2', previous_url: null },
      total_count: 2,
      data_updated_at: '2026-01-01T00:00:00.000000Z',
      data: [KANJI_RESOURCE],
    }
    const page2 = {
      object: 'collection',
      url: 'page2',
      pages: { per_page: 2, next_url: null, previous_url: 'page1' },
      total_count: 2,
      data_updated_at: '2026-02-02T00:00:00.000000Z',
      data: [{ ...KANJI_RESOURCE, id: 441 }],
    }
    const { fetchImpl, requests } = mockFetch([page1, page2])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    const result = await client.subjects()

    expect(requests).toHaveLength(2)
    expect(requests[1]!.url).toBe('https://api.wanikani.com/v2/subjects?page=2')
    expect(result.subjects.map((subject) => subject.id)).toEqual([440, 441])
    expect(result.updatedAt).toBe('2026-02-02T00:00:00.000000Z')
  })

  it('passes updated_after and de-duplicates repeated subjects', async () => {
    const page = {
      object: 'collection',
      url: '',
      pages: { per_page: 1, next_url: null, previous_url: null },
      total_count: 2,
      data_updated_at: '2026-03-03T00:00:00.000000Z',
      data: [KANJI_RESOURCE, KANJI_RESOURCE],
    }
    const { fetchImpl, requests } = mockFetch([page])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    const result = await client.subjects('2026-01-01T00:00:00.000000Z')

    expect(requests[0]!.url).toContain('updated_after=2026-01-01T00')
    expect(result.subjects).toHaveLength(1)
  })

  it('maps assignments, including kana-only vocabulary', async () => {
    const page = {
      object: 'collection',
      url: '',
      pages: { per_page: 500, next_url: null, previous_url: null },
      total_count: 2,
      data_updated_at: '2026-01-05T00:00:00.000000Z',
      data: [
        {
          id: 1,
          object: 'assignment',
          url: '',
          data_updated_at: null,
          data: {
            subject_id: 440,
            subject_type: 'kanji',
            srs_stage: 5,
            available_at: '2026-01-06T09:00:00.000000Z',
            started_at: '2026-01-01T09:00:00.000000Z',
          },
        },
        {
          id: 2,
          object: 'assignment',
          url: '',
          data_updated_at: null,
          data: {
            subject_id: 2460,
            subject_type: 'kana_vocabulary',
            srs_stage: 1,
            available_at: null,
          },
        },
      ],
    }
    const { fetchImpl } = mockFetch([page])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    const { assignments, updatedAt } = await client.assignments()

    expect(updatedAt).toBe('2026-01-05T00:00:00.000000Z')
    expect(assignments).toHaveLength(2)
    expect(assignments[0]).toMatchObject({
      id: 1,
      subjectId: 440,
      subjectType: 'kanji',
      srsStageNumber: 5,
      isKanaOnlyVocab: false,
    })
    expect(assignments[0]!.availableAt).toBe(Date.parse('2026-01-06T09:00:00.000000Z') / 1000)
    expect(assignments[1]).toMatchObject({
      subjectType: 'vocabulary',
      isKanaOnlyVocab: true,
      availableAt: undefined,
    })
  })

  it('maps study materials', async () => {
    const page = {
      object: 'collection',
      url: '',
      pages: { per_page: 500, next_url: null, previous_url: null },
      total_count: 1,
      data_updated_at: null,
      data: [
        {
          id: 33,
          object: 'study_material',
          url: '',
          data_updated_at: null,
          data: {
            subject_id: 440,
            meaning_note: 'note',
            reading_note: null,
            meaning_synonyms: ['solar'],
            hidden: false,
          },
        },
      ],
    }
    const { fetchImpl } = mockFetch([page])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    const { studyMaterials } = await client.studyMaterials()
    expect(studyMaterials).toEqual([
      {
        id: 33,
        subjectId: 440,
        meaningNote: 'note',
        readingNote: undefined,
        meaningSynonyms: ['solar'],
        hidden: false,
      },
    ])
  })

  it('parses /user into epoch seconds', async () => {
    const { fetchImpl } = mockFetch([
      {
        object: 'user',
        url: '',
        data_updated_at: null,
        data: {
          username: 'tibuchivn',
          level: 17,
          profile_url: 'https://www.wanikani.com/users/tibuchivn',
          started_at: '2024-01-01T00:00:00.000000Z',
          current_vacation_started_at: null,
          subscription: {
            active: true,
            max_level_granted: 60,
            period_ends_at: '2027-01-01T00:00:00.000000Z',
          },
        },
      },
    ])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    const user = await client.user()
    expect(user.username).toBe('tibuchivn')
    expect(user.level).toBe(17)
    expect(user.subscribed).toBe(true)
    expect(user.maxLevelGrantedBySubscription).toBe(60)
    expect(user.startedAt).toBe(1704067200)
    expect(user.subscriptionEndsAt).toBe(1798761600)
  })

  it('raises a typed error with the status and body on 401', async () => {
    const { fetchImpl } = mockFetch([jsonResponse({ error: 'Unauthorized' }, 401)])
    const client = new WaniKaniClient({ token: 'bad', fetchImpl })

    const error = (await client.user().catch((caught: unknown) => caught)) as WaniKaniApiError
    expect(error).toBeInstanceOf(WaniKaniApiError)
    expect(error.status).toBe(401)
    expect(error.body).toContain('Unauthorized')
    expect(error.message).toMatch(/401/)
  })

  it('rejects an empty token', () => {
    expect(() => new WaniKaniClient({ token: '   ' })).toThrow(/API token/)
  })
})

describe('parseSubject', () => {
  it('splits primary/alternate readings and drops None/unknown types', () => {
    const subject = parseSubject(KANJI_RESOURCE)
    expect(subject.japanese).toBe('日')
    expect(subject.hasKanji).toBe(true)
    expect(subject.hasVocabulary).toBe(false)
    expect(subject.primaryReadings).toEqual(['にち'])
    expect(subject.alternateReadings).toEqual(['ひ'])
    expect(subject.componentSubjectIds).toEqual([1, 2])
    expect(subject.amalgamationSubjectIds).toEqual([100, 101])
    expect(subject.meaningMnemonic).toBe('The sun is a day.')
  })

  it('maps meanings including auxiliary whitelist/blacklist and drops unknown types', () => {
    const subject = parseSubject(KANJI_RESOURCE)
    expect(subject.meanings).toEqual([
      { meaning: 'Sun', type: 'primary' },
      { meaning: 'Day', type: 'secondary' },
      { meaning: 'Days', type: 'whitelist' },
      { meaning: 'Sunday', type: 'blacklist' },
    ])
  })
})
