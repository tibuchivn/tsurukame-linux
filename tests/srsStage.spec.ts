// SRS stage model: values, categories, clamping and the published intervals.
import { describe, expect, it } from 'vitest'

import {
  MAX_STAGE_DURATION_SECONDS,
  SrsStage,
  advanceStage,
  minimumTimeUntilGuru,
  nextStage,
  previousStage,
  stageCategory,
  stageDuration,
  stageName,
} from '../src/srs/srsStage.js'

describe('SRS stages', () => {
  it('uses the WaniKani stage numbers', () => {
    expect(SrsStage.unlocking).toBe(0)
    expect(SrsStage.apprentice4).toBe(4)
    expect(SrsStage.guru1).toBe(5)
    expect(SrsStage.burned).toBe(9)
  })

  it('names stages like the app', () => {
    expect(stageName(SrsStage.unlocking)).toBe('Lesson')
    expect(stageName(SrsStage.apprentice1)).toBe('Apprentice I')
    expect(stageName(SrsStage.guru2)).toBe('Guru II')
    expect(stageName(SrsStage.burned)).toBe('Burned')
  })

  it('maps stages to categories', () => {
    expect(stageCategory(SrsStage.unlocking)).toBe('apprentice')
    expect(stageCategory(SrsStage.apprentice4)).toBe('apprentice')
    expect(stageCategory(SrsStage.guru1)).toBe('guru')
    expect(stageCategory(SrsStage.guru2)).toBe('guru')
    expect(stageCategory(SrsStage.master)).toBe('master')
    expect(stageCategory(SrsStage.enlightened)).toBe('enlightened')
    expect(stageCategory(SrsStage.burned)).toBe('burned')
  })

  it('clamps advancement between Apprentice I and Burned', () => {
    expect(nextStage(SrsStage.apprentice1)).toBe(SrsStage.apprentice2)
    expect(nextStage(SrsStage.burned)).toBe(SrsStage.burned)
    expect(previousStage(SrsStage.guru1)).toBe(SrsStage.apprentice4)
    // advanced(by:) never returns Unlocking or below.
    expect(previousStage(SrsStage.unlocking)).toBe(SrsStage.apprentice1)
    expect(advanceStage(SrsStage.apprentice1, 3)).toBe(SrsStage.apprentice4)
  })

  it('uses accelerated intervals on levels 1-2 only', () => {
    expect(stageDuration(SrsStage.apprentice1, 1)).toBe(7_200)
    expect(stageDuration(SrsStage.apprentice1, 2)).toBe(7_200)
    expect(stageDuration(SrsStage.apprentice1, 3)).toBe(14_400)
    expect(stageDuration(SrsStage.apprentice4, 1)).toBe(82_800)
    expect(stageDuration(SrsStage.apprentice4, 10)).toBe(169_200)
    // Guru and above are never accelerated.
    expect(stageDuration(SrsStage.guru1, 1)).toBe(601_200)
    expect(stageDuration(SrsStage.enlightened, 60)).toBe(MAX_STAGE_DURATION_SECONDS)
    expect(stageDuration(SrsStage.unlocking, 1)).toBe(0)
    expect(stageDuration(SrsStage.burned, 1)).toBe(0)
  })

  it('sums apprentice intervals until Guru', () => {
    expect(minimumTimeUntilGuru(SrsStage.apprentice1, 5)).toBe(14_400 + 28_800 + 82_800 + 169_200)
    expect(minimumTimeUntilGuru(SrsStage.apprentice1, 2)).toBe(7_200 + 14_400 + 28_800 + 82_800)
    expect(minimumTimeUntilGuru(SrsStage.apprentice4, 9)).toBe(169_200)
    expect(minimumTimeUntilGuru(SrsStage.guru1, 9)).toBe(0)
  })
})
