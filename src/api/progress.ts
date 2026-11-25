// Review/lesson progress payloads, ported from APIClient.swift
// (`startAssignment` and `createReview`).

export interface Progress {
  assignmentId: number
  isLesson: boolean
  /** Wrong answers since the item was last reset — sent as `incorrect_*_answers`. */
  meaningWrongCount: number
  readingWrongCount: number
  /** When the answer happened, epoch seconds. */
  createdAt?: number
}

export interface CreateReviewBody {
  review: {
    assignment_id: number
    incorrect_meaning_answers: number
    incorrect_reading_answers: number
    created_at?: string
  }
}

export interface StartAssignmentBody {
  started_at: string
}

/**
 * The original omits `created_at` for answers newer than 15 minutes, to tolerate
 * client clock drift (`progress.createdAtDate.timeIntervalSinceNow < -900`).
 */
export const CLOCK_DRIFT_TOLERANCE_SECONDS = 900

export function toIsoSeconds(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function createReviewBody(
  progress: Progress,
  nowMilliseconds: number = Date.now(),
): CreateReviewBody {
  const body: CreateReviewBody = {
    review: {
      assignment_id: progress.assignmentId,
      incorrect_meaning_answers: progress.meaningWrongCount,
      incorrect_reading_answers: progress.readingWrongCount,
    },
  }

  if (progress.createdAt !== undefined && progress.createdAt * 1000 - nowMilliseconds < -900_000) {
    body.review.created_at = toIsoSeconds(progress.createdAt)
  }

  return body
}

export function startAssignmentBody(
  progress: Progress,
  nowMilliseconds: number = Date.now(),
): StartAssignmentBody {
  const createdAt =
    progress.createdAt !== undefined ? progress.createdAt : Math.trunc(nowMilliseconds / 1000)
  return { started_at: toIsoSeconds(createdAt) }
}
