// Review engine: the queue/interleaving rules from ios/ReviewSession.swift, made
// IO-free so they can be tested directly. The app asks one task at a time
// (meaning then reading per subject, i.e. the "group meaning/reading" behaviour);
// a wrong answer puts that task back at the end of the queue.
import type { TaskType } from './types.js'

export interface EngineItem {
  assignmentId: number
  subjectId: number
  /** Both tasks for kanji/vocabulary, meaning only for radicals. */
  tasks: TaskType[]
  /** WaniKani `srs_stage` at the time the session started (for the SRS label). */
  srsStage?: number
  /** Primary reading, for the "previous word" line under the next question. */
  reading?: string
}

export interface EngineTask {
  item: EngineItem
  task: TaskType
  itemIndex: number
}

interface HistoryEntry {
  task: EngineTask
  correct: boolean
  completedItemIndex?: number
}

export interface ReviewSummary {
  total: number
  reviewed: number
  remaining: number
  tasksAnswered: number
  tasksCorrect: number
  accuracy: number
  wrongCounts: Array<{ assignmentId: number; task: TaskType; count: number }>
}

export class ReviewEngine {
  private readonly items: EngineItem[]
  private queue: EngineTask[] = []
  private completedItems = new Set<number>()
  private wrongs = new Map<string, number>()
  private doneTasks = new Set<string>()
  private history: HistoryEntry[] = []
  private currentTask: EngineTask | null = null
  private wrappingUp = false
  /** The subjects that make up the wrap-up queue (hand + answered-wrong + the random extras). */
  private wrapUpItems: Set<number> = new Set()
  private readonly random: () => number
  private tasksAnswered = 0
  private tasksCorrect = 0
  /** iOS `lastMarkAnswerWasFirstTime`: only a first-attempt wrong answer can be overridden. */
  private lastAnswerWasFirstTry = false
  private readonly onItemComplete: (
    item: EngineItem,
    wrongs: { meaning: number; reading: number },
  ) => void | Promise<void>

  constructor(
    items: EngineItem[],
    onItemComplete: (item: EngineItem, wrongs: { meaning: number; reading: number }) => void | Promise<void> = () => {},
    options: {
      groupTasks?: boolean
      batchSize?: number
      meaningFirst?: boolean
      /** Injectable RNG for the random subjects added on wrap-up, for tests. */
      random?: () => number
    } = {},
  ) {
    this.items = items
    this.onItemComplete = onItemComplete
    this.random = options.random ?? Math.random

    // iOS semantics: `meaningFirst` fixes the order inside a subject, and
    // `groupMeaningReading` decides whether both tasks of a subject are asked
    // back-to-back or in waves per batch of `reviewBatchSize` items.
    const orderedTasks = (item: EngineItem): TaskType[] =>
      options.meaningFirst === false ? [...item.tasks].reverse() : item.tasks

    if (options.groupTasks === false) {
      const chunkSize = Math.max(1, options.batchSize ?? items.length)
      const flat: EngineTask[] = []
      for (let start = 0; start < items.length; start += chunkSize) {
        const chunk = items
          .slice(start, start + chunkSize)
          .map((item, offset) => ({ item, itemIndex: start + offset }))
        flat.push(
          ...chunk.flatMap(({ item, itemIndex }) =>
            orderedTasks(item)
              .slice(0, 1)
              .map((task) => ({ item, task, itemIndex })),
          ),
          ...chunk.flatMap(({ item, itemIndex }) =>
            orderedTasks(item)
              .slice(1)
              .map((task) => ({ item, task, itemIndex })),
          ),
        )
      }
      this.queue = flat
    } else {
      this.queue = items.flatMap((item, itemIndex) =>
        orderedTasks(item).map((task) => ({ item, task, itemIndex })),
      )
    }
    this.currentTask = this.queue.shift() ?? null
  }

  get total(): number {
    return this.items.length
  }

  get completed(): number {
    return this.completedItems.size
  }

  get remaining(): number {
    return this.items.length - this.completedItems.size
  }

  /** Tasks graded so far and how many of them were correct (live accuracy). */
  get answeredCount(): number {
    return this.tasksAnswered
  }

  get correctCount(): number {
    return this.tasksCorrect
  }

  get isWrappingUp(): boolean {
    return this.wrappingUp
  }

  /** Subjects still to finish in the wrap-up queue; 0 when not wrapping up. */
  get wrapUpLeft(): number {
    if (!this.wrappingUp) {
      return 0
    }
    let left = 0
    for (const index of this.wrapUpItems) {
      if (!this.completedItems.has(index)) {
        left += 1
      }
    }
    return left
  }

  /** True once every task is answered (or wrap-up ended the session). */
  get isFinished(): boolean {
    return this.currentTask === null
  }

  current(): EngineTask | null {
    return this.currentTask
  }

  /** Wrong answers recorded for the item currently being asked. */
  wrongsFor(assignmentId: number): { meaning: number; reading: number } {
    return {
      meaning: this.wrongs.get(`${assignmentId}:meaning`) ?? 0,
      reading: this.wrongs.get(`${assignmentId}:reading`) ?? 0,
    }
  }

  private taskKey(task: EngineTask): string {
    return `${task.item.assignmentId}:${task.task}`
  }

  private itemComplete(item: EngineItem): boolean {
    return item.tasks.every((task) => this.doneTasks.has(`${item.assignmentId}:${task}`))
  }

  /** Grades the current task. Returns the item when this answer finished it. */
  answer(correct: boolean): EngineItem | undefined {
    const task = this.currentTask
    if (task === null) {
      return undefined
    }

    this.tasksAnswered += 1
    const entry: HistoryEntry = { task, correct }
    this.lastAnswerWasFirstTry = !this.wrongs.has(this.taskKey(task))

    if (!correct) {
      const key = this.taskKey(task)
      this.wrongs.set(key, (this.wrongs.get(key) ?? 0) + 1)
      // Re-ask after the rest of the queue.
      this.queue.push(task)
    } else {
      this.tasksCorrect += 1
      this.doneTasks.add(this.taskKey(task))

      if (this.itemComplete(task.item) && !this.completedItems.has(task.itemIndex)) {
        this.completedItems.add(task.itemIndex)
        entry.completedItemIndex = task.itemIndex
        void this.onItemComplete(task.item, this.wrongsFor(task.item.assignmentId))
      }
    }

    this.history.push(entry)
    this.advance()
    return entry.completedItemIndex === undefined ? undefined : task.item
  }

  private advance(): void {
    this.currentTask = this.queue.shift() ?? null
  }

  /**
   * Reverts the last graded answer: restores its wrong count, un-completes the item
   * if that answer was the one that finished it, and asks the task again.
   */
  undo(): EngineTask | null {
    const entry = this.history.pop()
    if (entry === undefined) {
      return null
    }

    this.tasksAnswered -= 1
    const key = this.taskKey(entry.task)

    if (entry.correct) {
      this.tasksCorrect -= 1
      this.doneTasks.delete(key)
    } else {
      const count = this.wrongs.get(key) ?? 0
      if (count <= 1) {
        this.wrongs.delete(key)
      } else {
        this.wrongs.set(key, count - 1)
      }
    }

    if (entry.completedItemIndex !== undefined) {
      this.completedItems.delete(entry.completedItemIndex)
    }

    // Drop any queued copy of this task, then make it current again.
    this.queue = this.queue.filter((task) => this.taskKey(task) !== key)
    if (this.currentTask !== null) {
      this.queue.unshift(this.currentTask)
    }
    this.currentTask = entry.task
    return entry.task
  }

  /**
   * True when the previous answer can still be overridden ("I was right" in the iOS
   * app): it was wrong and it was the task's first attempt.
   */
  canOverride(): boolean {
    const last = this.history[this.history.length - 1]
    return last !== undefined && !last.correct && this.lastAnswerWasFirstTry
  }

  /**
   * iOS `OverrideAnswerCorrect`: the user says the grader was wrong. The previous wrong
   * answer becomes correct — its wrong count is removed, the task is done, and the item
   * completes if that was its last task. `tasksAnswered` stays as it was (the wrong
   * answer was counted), and `tasksCorrect` grows, exactly like the original.
   * Returns the item when the override completes it.
   */
  override(): EngineItem | undefined {
    if (!this.canOverride()) {
      return undefined
    }
    const entry = this.history[this.history.length - 1]!
    const key = this.taskKey(entry.task)

    this.wrongs.delete(key)
    this.tasksCorrect += 1
    this.doneTasks.add(key)
    this.queue = this.queue.filter((task) => this.taskKey(task) !== key)
    entry.correct = true
    this.lastAnswerWasFirstTry = false

    // A single-task subject re-shows the same task after a wrong answer, so the override
    // leaves it staring at a finished task unless we move on.
    if (this.currentTask !== null && this.taskKey(this.currentTask) === key) {
      this.advance()
    }

    let completed: EngineItem | undefined
    if (this.itemComplete(entry.task.item) && !this.completedItems.has(entry.task.itemIndex)) {
      this.completedItems.add(entry.task.itemIndex)
      entry.completedItemIndex = entry.task.itemIndex
      completed = entry.task.item
      void this.onItemComplete(entry.task.item, this.wrongsFor(entry.task.item.assignmentId))
    }
    return completed
  }

  /**
   * Stop introducing new subjects, but first finish what this session already touched: the
   * subject in hand and every subject that was answered wrong (its wrong task comes back
   * until it is answered right). `extraItems` more subjects are then picked at random from
   * the ones not seen yet and added to the wrap-up queue. Everything else is dropped.
   * Returns how many subjects are in the wrap-up queue.
   */
  wrapUp(extraItems = 0): number {
    this.wrappingUp = true
    const keep = new Set<number>()
    if (this.currentTask !== null) {
      keep.add(this.currentTask.itemIndex)
    }
    for (const [key, count] of this.wrongs.entries()) {
      if (count <= 0) {
        continue
      }
      const assignmentId = Number(key.split(':')[0])
      const index = this.items.findIndex((item) => item.assignmentId === assignmentId)
      if (index >= 0) {
        keep.add(index)
      }
    }
    const candidates = this.items
      .map((_, index) => index)
      .filter((index) => !keep.has(index) && !this.completedItems.has(index))
    let remaining = Math.max(0, Math.trunc(extraItems))
    while (remaining > 0 && candidates.length > 0) {
      const pick = Math.floor(this.random() * candidates.length)
      keep.add(candidates[pick]!)
      candidates.splice(pick, 1)
      remaining -= 1
    }
    this.wrapUpItems = keep
    this.queue = this.queue.filter(
      (task) => keep.has(task.itemIndex) && !this.doneTasks.has(this.taskKey(task)),
    )
    return keep.size
  }

  summary(): ReviewSummary {
    const wrongCounts: ReviewSummary['wrongCounts'] = []
    for (const [key, count] of this.wrongs.entries()) {
      const [assignmentId, task] = key.split(':')
      wrongCounts.push({ assignmentId: Number(assignmentId), task: task as TaskType, count })
    }

    return {
      total: this.total,
      reviewed: this.completed,
      remaining: this.remaining,
      tasksAnswered: this.tasksAnswered,
      tasksCorrect: this.tasksCorrect,
      accuracy:
        this.tasksAnswered === 0 ? 100 : Math.trunc((this.tasksCorrect / this.tasksAnswered) * 100),
      wrongCounts,
    }
  }
}
