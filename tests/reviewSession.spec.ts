// Review engine rules + the session wiring that grades answers and sends progress.
import { describe, expect, it } from 'vitest'

import { Session } from '../src/server/session.js'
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

describe('Session review flow (demo data)', () => {
  async function demoSession(): Promise<Session> {
    const session = new Session({ demo: true })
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
