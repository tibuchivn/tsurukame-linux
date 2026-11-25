// Offline write queue backed by the `pending_progress` table (schema v9:
// `id INTEGER PRIMARY KEY, pb BLOB`). The original stores a protobuf; this port
// stores JSON until a protobuf codec is needed.
import type { Progress } from '../api/progress.js'
import type { Database } from './sqlite.js'

export interface PendingProgressRow {
  id: number
  progress: Progress
}

export function enqueueProgress(db: Database, progress: Progress): number {
  const result = db
    .prepare('INSERT INTO pending_progress (pb) VALUES (?)')
    .run(JSON.stringify(progress))
  return Number(result.lastInsertRowid)
}

export function listPendingProgress(db: Database): PendingProgressRow[] {
  const rows = db.prepare('SELECT id, pb FROM pending_progress ORDER BY id').all() as Array<{
    id: number
    pb: string | Uint8Array
  }>

  const pending: PendingProgressRow[] = []
  for (const row of rows) {
    const raw = typeof row.pb === 'string' ? row.pb : new TextDecoder().decode(row.pb)
    try {
      pending.push({ id: Number(row.id), progress: JSON.parse(raw) as Progress })
    } catch {
      // A row we cannot parse is dropped: it can never be sent successfully.
      deletePendingProgress(db, Number(row.id))
    }
  }
  return pending
}

export function deletePendingProgress(db: Database, id: number): void {
  db.prepare('DELETE FROM pending_progress WHERE id = ?').run(id)
}

export interface FlushResult {
  sent: number
  failed: number
  /** First error, for surfacing in the UI. */
  error?: unknown
}

/**
 * Sends queued progress in id order (oldest first). Rows are deleted only after
 * the server accepted them, so a failure leaves the rest of the queue intact.
 */
export async function flushPendingProgress(
  db: Database,
  send: (progress: Progress) => Promise<void>,
): Promise<FlushResult> {
  const pending = listPendingProgress(db)
  let sent = 0
  let failed = 0
  let error: unknown

  for (const row of pending) {
    try {
      await send(row.progress)
      deletePendingProgress(db, row.id)
      sent += 1
    } catch (caught) {
      failed += 1
      error = caught
      break
    }
  }

  return error === undefined ? { sent, failed } : { sent, failed, error }
}
