// Tiny append-only log so a desktop launch (menu icon, no terminal) still leaves a
// trace. Writes go to $XDG_DATA_HOME/tsurukame/log/server.log, rotated at 5 MB.
// Logging must never break the request path, so every failure here is swallowed.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const MAX_BYTES = 5 * 1024 * 1024

export function logPath(): string {
  if (process.env.TSURUKAME_LOG !== undefined && process.env.TSURUKAME_LOG !== '') {
    return process.env.TSURUKAME_LOG
  }
  const base = process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share')
  return join(base, 'tsurukame', 'log', 'server.log')
}

function rotate(path: string): void {
  try {
    if (statSync(path).size > MAX_BYTES) {
      renameSync(path, `${path}.1`)
    }
  } catch {
    // Missing file (first run) or a racing rotation: nothing to do.
  }
}

/**
 * Tests construct Sessions by the hundred; they must not append to the log a real
 * desktop run writes. An explicit TSURUKAME_LOG always wins (the log test uses it).
 */
export function fileLoggingEnabled(): boolean {
  if (process.env.TSURUKAME_LOG !== undefined && process.env.TSURUKAME_LOG !== '') {
    return true
  }
  return process.env.VITEST !== 'true' && process.env.NODE_ENV !== 'test'
}

export type LogLevel = 'info' | 'warn' | 'error'

export function log(level: LogLevel, message: string, fields?: Record<string, unknown>): void {
  const line =
    `${new Date().toISOString()} [${level}] ${message}` +
    (fields === undefined ? '' : ` ${JSON.stringify(fields)}`) +
    '\n'

  if (!fileLoggingEnabled()) {
    return
  }

  // Keep the terminal useful when the sidecar is started by hand.
  try {
    if (level === 'error') {
      process.stderr.write(line)
    } else {
      process.stdout.write(line)
    }
  } catch {
    // stdout can be gone (parent died); the file write below still matters.
  }

  try {
    const path = logPath()
    mkdirSync(dirname(path), { recursive: true })
    rotate(path)
    appendFileSync(path, line)
  } catch {
    // Never let logging take the server down.
  }
}

export const logInfo = (message: string, fields?: Record<string, unknown>): void =>
  log('info', message, fields)
export const logWarn = (message: string, fields?: Record<string, unknown>): void =>
  log('warn', message, fields)
export const logError = (message: string, fields?: Record<string, unknown>): void =>
  log('error', message, fields)

/** Times a synchronous step and logs it at info level. */
export function timed<T>(label: string, work: () => T, fields?: Record<string, unknown>): T {
  const start = Date.now()
  try {
    const result = work()
    logInfo(label, { ...fields, ms: Date.now() - start })
    return result
  } catch (error) {
    logError(`${label} failed`, {
      ...fields,
      ms: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}
