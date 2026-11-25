// Progress payloads and the offline write queue.
import { describe, expect, it } from 'vitest'

import { WaniKaniClient } from '../src/api/client.js'
import { createReviewBody, startAssignmentBody } from '../src/api/progress.js'
import { migrate } from '../src/db/migrations.js'
import { enqueueProgress, flushPendingProgress, listPendingProgress } from '../src/db/pendingProgress.js'
import { DatabaseSync } from '../src/db/sqlite.js'

const NOW = Date.parse('2026-06-01T12:00:00.000Z')

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function recordingFetch(bodies: Array<unknown | Response>) {
  const requests: Array<{ url: string; method: string; body?: string }> = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined,
    })
    const next = bodies.shift()
    return next instanceof Response ? next : jsonResponse(next)
  }) as unknown as typeof fetch
  return { fetchImpl, requests }
}

describe('progress payloads', () => {
  it('omits created_at for answers newer than 15 minutes', () => {
    const body = createReviewBody(
      {
        assignmentId: 99,
        isLesson: false,
        meaningWrongCount: 2,
        readingWrongCount: 1,
        createdAt: Math.trunc(NOW / 1000) - 60,
      },
      NOW,
    )
    expect(body).toEqual({
      review: { assignment_id: 99, incorrect_meaning_answers: 2, incorrect_reading_answers: 1 },
    })
  })

  it('includes created_at for older answers, without milliseconds', () => {
    const body = createReviewBody(
      {
        assignmentId: 99,
        isLesson: false,
        meaningWrongCount: 0,
        readingWrongCount: 0,
        createdAt: Math.trunc(NOW / 1000) - 1800,
      },
      NOW,
    )
    expect(body.review.created_at).toBe('2026-06-01T11:30:00Z')
  })

  it('builds the lesson start body from created_at', () => {
    expect(
      startAssignmentBody(
        { assignmentId: 5, isLesson: true, meaningWrongCount: 0, readingWrongCount: 0, createdAt: 1_700_000_000 },
        NOW,
      ),
    ).toEqual({ started_at: '2023-11-14T22:13:20Z' })
  })
})

describe('client.sendProgress', () => {
  it('PUTs /assignments/{id}/start for lessons', async () => {
    const { fetchImpl, requests } = recordingFetch([jsonResponse(undefined)])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    await client.sendProgress(
      { assignmentId: 7, isLesson: true, meaningWrongCount: 0, readingWrongCount: 0, createdAt: 1_700_000_000 },
      NOW,
    )

    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('PUT')
    expect(requests[0]!.url).toBe('https://api.wanikani.com/v2/assignments/7/start')
    expect(JSON.parse(requests[0]!.body!)).toEqual({ started_at: '2023-11-14T22:13:20Z' })
  })

  it('POSTs /reviews with the wrong-answer counts', async () => {
    const { fetchImpl, requests } = recordingFetch([jsonResponse(undefined)])
    const client = new WaniKaniClient({ token: 't', fetchImpl })

    await client.sendProgress(
      { assignmentId: 8, isLesson: false, meaningWrongCount: 1, readingWrongCount: 3 },
      NOW,
    )

    expect(requests[0]!.method).toBe('POST')
    expect(requests[0]!.url).toBe('https://api.wanikani.com/v2/reviews')
    expect(JSON.parse(requests[0]!.body!)).toEqual({
      review: { assignment_id: 8, incorrect_meaning_answers: 1, incorrect_reading_answers: 3 },
    })
  })
})

describe('pending progress queue', () => {
  function db() {
    const database = new DatabaseSync(':memory:')
    migrate(database, 0)
    return database
  }

  it('queues progress in id order and clears it after a successful flush', async () => {
    const database = db()
    enqueueProgress(database, { assignmentId: 1, isLesson: false, meaningWrongCount: 0, readingWrongCount: 0 })
    enqueueProgress(database, { assignmentId: 2, isLesson: true, meaningWrongCount: 1, readingWrongCount: 0 })

    expect(listPendingProgress(database).map((row) => row.progress.assignmentId)).toEqual([1, 2])

    const sent: number[] = []
    const result = await flushPendingProgress(database, async (progress) => {
      sent.push(progress.assignmentId)
    })

    expect(result).toEqual({ sent: 2, failed: 0 })
    expect(sent).toEqual([1, 2])
    expect(listPendingProgress(database)).toEqual([])
    database.close()
  })

  it('keeps the queue when the server rejects an item, oldest first', async () => {
    const database = db()
    enqueueProgress(database, { assignmentId: 1, isLesson: false, meaningWrongCount: 0, readingWrongCount: 0 })
    enqueueProgress(database, { assignmentId: 2, isLesson: false, meaningWrongCount: 0, readingWrongCount: 0 })

    const sent: number[] = []
    const result = await flushPendingProgress(database, async (progress) => {
      if (progress.assignmentId === 2) {
        throw new Error('offline')
      }
      sent.push(progress.assignmentId)
    })

    expect(sent).toEqual([1])
    expect(result.sent).toBe(1)
    expect(result.failed).toBe(1)
    expect((result.error as Error).message).toBe('offline')
    // 1 was accepted and removed; 2 is still queued.
    expect(listPendingProgress(database).map((row) => row.progress.assignmentId)).toEqual([2])
    database.close()
  })

  it('drops rows that cannot be parsed', () => {
    const database = db()
    database.prepare('INSERT INTO pending_progress (pb) VALUES (?)').run('not json')
    expect(listPendingProgress(database)).toEqual([])
    database.close()
  })
})
