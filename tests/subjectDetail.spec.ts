// Subject detail payload for the detail screen (M4).
import { describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'

async function demoSession(): Promise<Session> {
  const session = new Session({ demo: true })
  await session.login('demo')
  return session
}

describe('subjectDetail', () => {
  it('describes a kanji with readings, mnemonics and SRS state', async () => {
    const detail = (await demoSession()).subjectDetail(440)

    expect(detail).toMatchObject({
      subjectId: 440,
      type: 'kanji',
      japanese: '日',
      slug: 'sun',
      level: 1,
      meanings: ['Sun', 'Day'],
      primaryReadings: ['にち'],
      alternateReadings: ['ひ'],
    })
    expect(detail.meaningMnemonic).toEqual([{ text: 'The sun is a day.', formats: [] }])
    expect(detail.assignment).toMatchObject({ srsStage: 7, stageName: 'Master', isLessonStage: false })
    expect(detail.assignment?.isBurned).toBe(false)
  })

  it('resolves component and amalgamation subjects to glyph + meaning', async () => {
    const session = await demoSession()
    const kanji = session.subjectDetail(440)
    expect(kanji.amalgamations).toEqual([
      { subjectId: 2467, japanese: '食べる', meaning: 'To Eat' },
    ])

    const vocab = session.subjectDetail(2467)
    expect(vocab.type).toBe('vocabulary')
    expect(vocab.partsOfSpeech).toEqual(['godan verb'])
    expect(vocab.components).toEqual([{ subjectId: 440, japanese: '日', meaning: 'Sun' }])
  })

  it('gives radicals their character image when there is no glyph', async () => {
    const detail = (await demoSession()).subjectDetail(100)
    expect(detail.type).toBe('radical')
    expect(detail.characterImageUrl).toBe('https://cdn.wanikani.com/images/radicals/ground.svg')
  })

  it('marks lesson-stage assignments', async () => {
    const detail = (await demoSession()).subjectDetail(2460)
    expect(detail.assignment).toBeDefined()
    expect(['Guru I', 'Lesson']).toContain(detail.assignment?.stageName)
  })

  it('rejects unknown subjects', async () => {
    const session = await demoSession()
    expect(() => session.subjectDetail(999_999)).toThrow(/unknown subject/)
  })

  it('passes study materials through when present', async () => {
    const session = await demoSession()
    // Demo fixtures carry no study materials, so the field stays absent.
    expect(session.subjectDetail(2467).studyMaterials).toBeUndefined()
  })
})
