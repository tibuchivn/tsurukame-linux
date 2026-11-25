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
  private wrappedItemIndex: number | null = null
  private tasksAnswered = 0
  private tasksCorrect = 0
  private readonly onItemComplete: (
    item: EngineItem,
    wrongs: { meaning: number; reading: number },
  ) => void | Promise<void>

  constructor(
    items: EngineItem[],
    onItemComplete: (item: EngineItem, wrongs: { meaning: number; reading: number }) => void | Promise<void> = () => {},
    options: { groupTasks?: boolean } = {},
  ) {
    this.items = items
    this.onItemComplete = onItemComplete
    // groupTasks (iOS: groupMeaningReading) asks meaning+reading back-to-back;
    // otherwise all meanings are asked first, then all readings.
    this.queue =
      options.groupTasks === false
        ? [
            ...items.flatMap((item, itemIndex) =>
              item.tasks.includes('meaning') ? [{ item, task: 'meaning' as TaskType, itemIndex }] : [],
            ),
            ...items.flatMap((item, itemIndex) =>
              item.tasks.includes('reading') ? [{ item, task: 'reading' as TaskType, itemIndex }] : [],
            ),
          ]
        : items.flatMap((item, itemIndex) =>
            item.tasks.map((task) => ({ item, task, itemIndex })),
          )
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

  get isWrappingUp(): boolean {
    return this.wrappingUp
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
    if (this.wrappingUp) {
      // Wrap-up finishes the subject in hand, then stops without introducing new ones.
      const wrappedIndex = this.wrappedItemIndex
      this.currentTask =
        wrappedIndex === null
          ? null
          : (this.queue.find(
              (task) => task.itemIndex === wrappedIndex && !this.doneTasks.has(this.taskKey(task)),
            ) ?? null)
      if (this.currentTask !== null) {
        this.queue = this.queue.filter((task) => task !== this.currentTask)
      }
      return
    }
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

  /** Stop introducing new subjects; finish the subject currently being asked. */
  wrapUp(): number {
    this.wrappingUp = true
    this.wrappedItemIndex = this.currentTask?.itemIndex ?? null
    return this.currentTask === null ? 0 : 1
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
