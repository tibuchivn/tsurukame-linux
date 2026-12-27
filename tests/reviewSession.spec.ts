// Review engine rules + the session wiring that grades answers and sends progress.
import { describe, expect, it } from 'vitest'

import { Session, shuffle } from '../src/server/session.js'
import { DEFAULT_SETTINGS } from '../src/settings.js'
import { ReviewEngine, type EngineItem } from '../src/srs/reviewEngine.js'

function items(): EngineItem[] {
  return [
    { assignmentId: 1, subjectId: 440, tasks: ['meaning', 'reading'] },
    { assignmentId: 2, subjectId: 2460, tasks: ['meaning'] },
  ]
}

describe('ReviewEngine', () => {
  it('asks meaning then reading for the same subject', () => {
    const engine = new ReviewEngine(items())
    expect(engine.current()).toMatchObject({ task: 'meaning' })
    engine.answer(true)
    expect(engine.current()).toMatchObject({ task: 'reading', item: { assignmentId: 1 } })
    engine.answer(true)
    expect(engine.current()).toMatchObject({ task: 'meaning', item: { assignmentId: 2 } })
  })

  it('re-queues a wrong task and keeps the subject open', () => {
    const engine = new ReviewEngine(items())
    engine.answer(true) // 440 meaning
    engine.answer(true) // 440 reading -> item 1 complete

    expect(engine.completed).toBe(1)
    expect(engine.wrongsFor(1)).toEqual({ meaning: 0, reading: 0 })

    engine.answer(false) // 2460 meaning wrong
    expect(engine.wrongsFor(2)).toEqual({ meaning: 1, reading: 0 })
    expect(engine.completed).toBe(1)
    expect(engine.isFinished).toBe(false)
    // It comes back later, not immediately.
    expect(engine.current()).toMatchObject({ item: { assignmentId: 2 }, task: 'meaning' })
  })

  it('undoes a wrong answer and restores the count', () => {
    const engine = new ReviewEngine(items())
    engine.answer(false)
    expect(engine.wrongsFor(1).meaning).toBe(1)

    const restored = engine.undo()
    expect(restored).toMatchObject({ item: { assignmentId: 1 }, task: 'meaning' })
    expect(engine.wrongsFor(1).meaning).toBe(0)
    expect(engine.current()).toMatchObject({ item: { assignmentId: 1 }, task: 'meaning' })
  })

  it('undoes a correct answer that completed an item', () => {
    const engine = new ReviewEngine(items())
    engine.answer(true)
    engine.answer(true)
    expect(engine.completed).toBe(1)

    engine.undo()
    expect(engine.completed).toBe(0)
    expect(engine.current()).toMatchObject({ item: { assignmentId: 1 }, task: 'reading' })
  })

  it('wrap up finishes the current subject and stops', () => {
    const engine = new ReviewEngine(items())
    engine.answer(true) // 440 meaning done
    engine.wrapUp()
    engine.answer(true) // 440 reading done -> session over
    expect(engine.isFinished).toBe(true)
    expect(engine.completed).toBe(1)
    expect(engine.summary()).toMatchObject({ total: 2, reviewed: 1, remaining: 1 })
  })

  it('wrap up re-asks the subjects answered wrong before ending', () => {
    const three: EngineItem[] = [
      { assignmentId: 1, subjectId: 440, tasks: ['meaning'] },
      { assignmentId: 2, subjectId: 2460, tasks: ['meaning'] },
      { assignmentId: 3, subjectId: 4400, tasks: ['meaning'] },
    ]
    const engine = new ReviewEngine(three)
    engine.answer(false) // 1 wrong -> back of the queue, current moves to 2
    expect(engine.current()).toMatchObject({ item: { assignmentId: 2 } })

    engine.wrapUp()
    // 3 was never seen: dropped. 2 (in hand) and 1 (answered wrong) stay.
    engine.answer(true) // 2 right
    expect(engine.current()).toMatchObject({ item: { assignmentId: 1 }, task: 'meaning' })
    engine.answer(true) // 1 right the second time
    expect(engine.isFinished).toBe(true)
    expect(engine.completed).toBe(2)
    expect(engine.summary()).toMatchObject({ total: 3, reviewed: 2, remaining: 1 })
  })

  it('keeps re-asking during wrap up until the wrong task is right', () => {
    const engine = new ReviewEngine([
      { assignmentId: 1, subjectId: 440, tasks: ['meaning'] },
      { assignmentId: 2, subjectId: 2460, tasks: ['meaning'] },
    ])
    engine.answer(false) // 1 wrong
    engine.wrapUp()
    engine.answer(true) // 2 right, in hand when wrapping up
    expect(engine.current()).toMatchObject({ item: { assignmentId: 1 } })
    engine.answer(false) // still wrong: comes back
    expect(engine.current()).toMatchObject({ item: { assignmentId: 1 } })
    expect(engine.isFinished).toBe(false)
    engine.answer(true)
    expect(engine.isFinished).toBe(true)
    expect(engine.completed).toBe(2)
  })

  it('wrap up adds random unseen subjects and counts them down', () => {
    const many: EngineItem[] = Array.from({ length: 8 }, (_, index) => ({
      assignmentId: index + 1,
      subjectId: 100 + index,
      tasks: ['meaning'],
    }))
    const engine = new ReviewEngine(many, undefined, { random: () => 0 })
    expect(engine.wrapUpLeft).toBe(0)

    // The subject in hand plus two random subjects from the seven not seen yet.
    engine.wrapUp(2)
    expect(engine.wrapUpLeft).toBe(3)
    engine.answer(true)
    expect(engine.wrapUpLeft).toBe(2)
    engine.answer(true)
    expect(engine.wrapUpLeft).toBe(1)
    engine.answer(true)
    expect(engine.wrapUpLeft).toBe(0)
    expect(engine.isFinished).toBe(true)
    expect(engine.completed).toBe(3)
    // 0 is the subject already in hand, then the two picked with rng() = 0.
    expect(engine.summary()).toMatchObject({ total: 8, reviewed: 3 })
  })

  it('wrap up never picks a subject that is already complete, and never more than exist', () => {
    const two: EngineItem[] = [
      { assignmentId: 1, subjectId: 440, tasks: ['meaning'] },
      { assignmentId: 2, subjectId: 2460, tasks: ['meaning'] },
    ]
    const engine = new ReviewEngine(two, undefined, { random: () => 0 })
    engine.answer(true) // item 1 done
    engine.wrapUp(5) // asks for more than is left
    expect(engine.wrapUpLeft).toBe(1)
    engine.answer(true)
    expect(engine.isFinished).toBe(true)
    expect(engine.completed).toBe(2)
  })

  it('reports accuracy and wrong counts in the summary', () => {
    const engine = new ReviewEngine(items())
    engine.answer(false) // wrong
    engine.answer(true) // 440 meaning right (after re-queue order)
    engine.answer(true) // 2460 meaning
    engine.answer(true) // back to the re-queued 440 meaning? no: reading next
    const summary = engine.summary()
    expect(summary.tasksAnswered).toBeGreaterThan(0)
    expect(summary.accuracy).toBeLessThan(100)
    expect(summary.wrongCounts).toContainEqual({ assignmentId: 1, task: 'meaning', count: 1 })
  })
})

describe('review order', () => {
  it('shuffle is a permutation and is not the identity', () => {
    let seed = 42
    const rng = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    const output = shuffle(input, rng)
    expect([...output].sort((a, b) => a - b)).toEqual(input)
    expect(output).not.toEqual(input)
    // The input array is left alone.
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('defaults to random, like the iOS app', () => {
    expect(DEFAULT_SETTINGS.reviewOrder).toBe('random')
  })

  it('shuffles the due queue when reviewOrder is random', async () => {
    const firsts = new Set<string>()
    for (let seed = 1; seed <= 12; seed += 1) {
      let state = seed
      const rng = (): number => {
        state = (state * 1103515245 + 12345) % 2147483648
        return state / 2147483648
      }
      const session = new Session({ demo: true, settings: { reviewOrder: 'random' }, random: rng })
      await session.login('demo')
      firsts.add(session.startReview().question?.japanese ?? '')
    }
    // Not the fixed level order: more than one subject can come first.
    expect(firsts.size).toBeGreaterThan(1)
  })
})

describe('Session review flow (demo data)', () => {
  // Level order: these tests read the queue positionally. Random order has its own tests.
  async function demoSession(): Promise<Session> {
    const session = new Session({ demo: true, settings: { reviewOrder: 'level' } })
    await session.login('demo')
    return session
  }

  it('builds a review session from the due queue', async () => {
    const session = await demoSession()
    const state = session.startReview()
    expect(state.total).toBe(5)
    expect(state.question).not.toBeNull()
    expect(state.finished).toBe(false)
  })

  it('adds the configured number of random subjects on wrap up', async () => {
    const session = new Session({
      demo: true,
      settings: { reviewOrder: 'level', wrapUpExtraItems: 2 },
      random: () => 0,
    })
    await session.login('demo')
    session.startReview()
    const wrapped = session.reviewWrapUp()
    expect(wrapped.wrappingUp).toBe(true)
    // The subject in hand plus the two configured extras.
    expect(wrapped.wrapUpLeft).toBe(3)
  })

  it('grades answers through the ported checker and records wrong counts', async () => {
    const session = await demoSession()
    const first = session.startReview().question!
    expect(first.taskType).toBe('meaning')

    const wrong = session.reviewAnswer('definitely not it')
    expect(wrong.accepted).toBe(false)
    expect(wrong.result.result).toBe('incorrect')
    // The failed task goes to the back of the queue, so another task comes up now.
    expect(wrong.state.question).not.toBeNull()
    expect(session.reviewSummary().wrongCounts).toContainEqual({
      assignmentId: first.assignmentId,
      task: 'meaning',
      count: 1,
    })
    // The summary the UI gets also labels the miss: word, type, SRS stage.
    expect(session.reviewSummary().missed[0]).toMatchObject({
      assignmentId: first.assignmentId,
      subjectId: first.subjectId,
      japanese: '日',
      type: 'kanji',
      task: 'meaning',
      count: 1,
      stageName: first.stageName,
    })
    expect(session.reviewSummary().missed[0]?.primaryMeaning.length).toBeGreaterThan(0)
  })

  it('advances to the reading task after a correct meaning', async () => {
    const session = await demoSession()
    const first = session.startReview().question!

    const right = session.reviewAnswer('sun')
    expect(right.accepted).toBe(true)
    expect(right.state.question?.subjectId).toBe(first.subjectId)
    expect(right.state.question?.taskType).toBe('reading')
  })

  it('drops completed subjects from the local assignment cache', async () => {
    const session = await demoSession()
    const before = session.queue('reviews').length
    session.startReview()

    // Answer the first subject fully (meaning + reading).
    session.reviewAnswer('sun')
    session.reviewAnswer('nichi')
    // Completion runs through an async send, so let the microtask queue settle.
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(session.queue('reviews').length).toBe(before - 1)
  })

  it('supports undo and wrap up', async () => {
    const session = await demoSession()
    session.startReview()
    session.reviewAnswer('sun')

    const undone = session.reviewUndo()
    expect(undone.question?.taskType).toBe('meaning')

    const wrapped = session.reviewWrapUp()
    expect(wrapped.wrappingUp).toBe(true)
  })
})

describe('ReviewEngine override ("I was right")', () => {
  function single(): EngineItem[] {
    return [{ assignmentId: 7, subjectId: 440, tasks: ['meaning', 'reading'] }]
  }

  it('turns a first-attempt wrong answer into a correct one', () => {
    const engine = new ReviewEngine(single())
    engine.answer(true) // meaning correct
    expect(engine.canOverride()).toBe(false)

    engine.answer(false) // reading wrong for the first time
    expect(engine.canOverride()).toBe(true)
    expect(engine.wrongsFor(7).reading).toBe(1)

    const completed = engine.override()
    expect(completed).toMatchObject({ assignmentId: 7 })
    expect(engine.wrongsFor(7)).toEqual({ meaning: 0, reading: 0 })
    expect(engine.completed).toBe(1)
    expect(engine.canOverride()).toBe(false)
    // Two tasks were asked (meaning, then the wrong reading); the override made both
    // count as correct without asking anything again.
    expect(engine.summary().tasksAnswered).toBe(2)
    expect(engine.summary().tasksCorrect).toBe(2)
  })

  it('refuses to override a second wrong or a correct answer', () => {
    const engine = new ReviewEngine([{ assignmentId: 9, subjectId: 1, tasks: ['meaning'] }])
    engine.answer(false)
    expect(engine.canOverride()).toBe(true)
    // Answering wrong again (the re-queued task comes back as the only task) must not
    // leave the override available: it is no longer the first attempt.
    engine.answer(false)
    expect(engine.canOverride()).toBe(false)
    expect(engine.override()).toBeUndefined()
    expect(engine.wrongsFor(9).meaning).toBe(2)
  })

  it('is not available before any answer, or right after a correct one', () => {
    const engine = new ReviewEngine(single())
    expect(engine.canOverride()).toBe(false)
    engine.answer(true)
    expect(engine.canOverride()).toBe(false)
  })

  it('can be undone like any other answer', () => {
    const engine = new ReviewEngine([{ assignmentId: 3, subjectId: 1, tasks: ['meaning'] }])
    engine.answer(false)
    engine.override()
    expect(engine.isFinished).toBe(true)

    const restored = engine.undo()
    expect(restored).toMatchObject({ item: { assignmentId: 3 }, task: 'meaning' })
    expect(engine.completed).toBe(0)
  })
})

describe('Session.reviewOverride', () => {
  async function session(): Promise<Session> {
    const instance = new Session({ demo: true, settings: { reviewOrder: 'level' } })
    await instance.login('demo')
    return instance
  }

  it('reports canOverride and completes the subject on override', async () => {
    const subject = await session()
    const question = subject.startReview().question!
    expect(question.taskType).toBe('meaning')
    expect(subject.reviewState().canOverride).toBe(false)

    // 日 is "Sun": a wrong answer marks it wrong on the first attempt.
    const wrong = subject.reviewAnswer('definitely not it')
    expect(wrong.accepted).toBe(false)
    expect(wrong.state.canOverride).toBe(true)

    const overridden = subject.reviewOverride()
    expect(overridden.overridden).toBe(true)
    expect(overridden.state.canOverride).toBe(false)
    // 日 still has its reading task, so the subject is not finished yet.
    expect(overridden.state.completed).toBe(0)
    expect(overridden.state.question?.taskType).toBe('reading')

    // Finishing the reading completes the subject.
    const reading = subject.reviewAnswer('nichi')
    expect(reading.accepted).toBe(true)
    expect(reading.state.completed).toBe(1)

    // The overridden meaning counts as correct; nothing is left in the wrong list.
    const summary = subject.reviewSummary()
    expect(summary.wrongCounts).toEqual([])
    expect(summary.tasksCorrect).toBeGreaterThanOrEqual(2)
  })

  it('does nothing when there is nothing to override', async () => {
    const subject = await session()
    subject.startReview()
    const response = subject.reviewOverride()
    expect(response.overridden).toBe(false)
    expect(response.state.completed).toBe(0)
  })

  it('reports live accuracy in the state', async () => {
    const subject = await session()
    subject.startReview()
    expect(subject.reviewState()).toMatchObject({ answered: 0, correct: 0, accuracy: 100 })
    // The question carries the SRS stage so the UI can show "kanji · Level 1 · Guru I".
    const question = subject.reviewState().question
    expect(typeof question?.srsStage).toBe('number')
    expect(question?.stageName).toMatch(/^(Lesson|Apprentice|Guru|Master|Enlightened|Burned)/)

    subject.reviewAnswer('sun')
    expect(subject.reviewState()).toMatchObject({ answered: 1, correct: 1, accuracy: 100 })

    // The reading of 日 is にち; this one is wrong.
    subject.reviewAnswer('nope')
    expect(subject.reviewState()).toMatchObject({ answered: 2, correct: 1, accuracy: 50 })
  })

  it('records wrong answers for the dashboard', async () => {
    // A real (in-memory) cache is needed: without a store there is nowhere to keep them.
    const subject = new Session({ demo: true, dbPath: ':memory:', settings: { reviewOrder: 'level' } })
    await subject.login('demo')
    subject.startReview()
    subject.reviewAnswer('moonfull') // 日 meaning: wrong
    const mistakes = subject.dashboard().recentMistakes
    expect(mistakes[0]).toMatchObject({
      subjectId: 440,
      japanese: '日',
      task: 'meaning',
      answer: 'moonfull',
    })
    expect(mistakes[0]?.primaryMeaning.length).toBeGreaterThan(0)
    // A second mistake on the other task of the same word shows up as its own row.
    subject.reviewAnswer('zzz') // 日 reading: wrong
    expect(subject.dashboard().recentMistakes.slice(0, 2).map((row) => row.task)).toEqual([
      'reading',
      'meaning',
    ])
  })
})
