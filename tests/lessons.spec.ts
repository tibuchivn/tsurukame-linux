// Lessons: subject detail, server-side grading, PUT /assignments/{id}/start.
import { describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'

async function demoSession(): Promise<Session> {
  const session = new Session({ demo: true })
  await session.login('demo')
  return session
}

describe('lesson detail', () => {
  it('exposes mnemonics, readings and audio for a kanji', async () => {
    const detail = (await demoSession()).lessonDetail(440)

    expect(detail).toMatchObject({
      subjectId: 440,
      type: 'kanji',
      japanese: '日',
      level: 1,
      meanings: ['Sun', 'Day'],
      primaryReadings: ['にち'],
      alternateReadings: ['ひ'],
      meaningMnemonic: 'The sun is a day.',
    })
    expect(detail.audioUrls).toEqual([])
  })

  it('keeps blacklisted meanings out of the taught list', async () => {
    const detail = (await demoSession()).lessonDetail(9000)
    expect(detail.meanings).toEqual(['Tea'])
    expect(detail.blacklistMeanings).toEqual([])
  })

  it('rejects unknown subjects', async () => {
    await expect(async () => (await demoSession()).lessonDetail(999_999)).rejects.toThrow(
      /unknown subject/,
    )
  })
})

describe('server-side answer grading', () => {
  it('accepts the exact meaning and reading', async () => {
    const session = await demoSession()
    expect(session.answer(2467, 'meaning', 'to eat').result).toBe('precise')
    expect(session.answer(2467, 'reading', 'たべる').result).toBe('precise')
  })

  it('normalizes case, spaces and punctuation', async () => {
    const session = await demoSession()
    expect(session.answer(2467, 'meaning', '  To-Eat.  ').result).toBe('precise')
  })

  it('accepts a one-edit typo as imprecise', async () => {
    const session = await demoSession()
    expect(session.answer(2467, 'meaning', 'to eatt').result).toBe('imprecise')
  })

  it('accepts romaji for a reading answer (the field converts it to kana)', async () => {
    const session = await demoSession()
    expect(session.answer(2460, 'reading', 'san').result).toBe('precise')
    expect(session.answer(2467, 'reading', 'taberu').result).toBe('precise')
  })

  it('rejects kanji typed where a reading was expected', async () => {
    const session = await demoSession()
    expect(session.answer(2467, 'reading', '食べる').result).toBe('contains_invalid_characters')
  })

  it('flags a reading given for a meaning question', async () => {
    const session = await demoSession()
    expect(session.answer(2467, 'meaning', 'taberu').result).toBe('is_reading_but_want_meaning')
  })
})

describe('starting a lesson', () => {
  it('marks started_at locally so the lesson leaves the queue', async () => {
    const session = await demoSession()
    const before = session.queue('lessons')
    expect(before.map((entry) => entry.assignmentId)).toEqual([7])

    const result = await session.startLesson(7)
    expect(result.startedAt).toBeGreaterThan(0)

    expect(session.queue('lessons')).toEqual([])
    // It is no longer a lesson, so it must not appear as a due review either.
    expect(session.queue('reviews').map((entry) => entry.assignmentId)).not.toContain(7)
  })

  it('rejects unknown assignments', async () => {
    const session = await demoSession()
    await expect(session.startLesson(424242)).rejects.toThrow(/unknown assignment/)
  })
})
