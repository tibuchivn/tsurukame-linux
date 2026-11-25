// Remembering the API token: keyring-first with a 0600 file fallback, cleared on logout
// and on a rejected (401) token. The token must never reach the log.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DEMO_ASSIGNMENTS, DEMO_SUBJECTS, DEMO_USER } from '../src/server/demoData.js'
import { Session } from '../src/server/session.js'
import { clearToken, loadToken, saveToken, tokenFilePath } from '../src/server/tokenStore.js'

const dirs: string[] = []
let previousConfig: string | undefined
let previousLog: string | undefined
let previousKeyring: string | undefined

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'tsurukame-token-'))
  dirs.push(dir)
  previousConfig = process.env.XDG_CONFIG_HOME
  previousLog = process.env.TSURUKAME_LOG
  previousKeyring = process.env.TSURUKAME_NO_KEYRING
  process.env.XDG_CONFIG_HOME = dir
  process.env.TSURUKAME_LOG = join(dir, 'server.log')
  // Never touch the user's real keyring from a test run.
  process.env.TSURUKAME_NO_KEYRING = '1'
})

afterEach(() => {
  if (previousConfig === undefined) {
    delete process.env.XDG_CONFIG_HOME
  } else {
    process.env.XDG_CONFIG_HOME = previousConfig
  }
  if (previousLog === undefined) {
    delete process.env.TSURUKAME_LOG
  } else {
    process.env.TSURUKAME_LOG = previousLog
  }
  if (previousKeyring === undefined) {
    delete process.env.TSURUKAME_NO_KEYRING
  } else {
    process.env.TSURUKAME_NO_KEYRING = previousKeyring
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function collection(data: unknown[]): Response {
  return new Response(
    JSON.stringify({
      object: 'collection',
      url: '',
      pages: { per_page: 500, next_url: null, previous_url: null },
      total_count: data.length,
      data_updated_at: '2026-11-01T00:00:00.000000Z',
      data,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

function api(options: { userStatus?: number } = {}): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST' || init?.method === 'PUT') {
      return new Response('', { status: 200 })
    }
    if (url.endsWith('/user')) {
      const status = options.userStatus ?? 200
      if (status !== 200) {
        return new Response('unauthorized', { status, statusText: 'Unauthorized' })
      }
      return new Response(
        JSON.stringify({ object: 'user', url, data_updated_at: null, data: DEMO_USER }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.includes('/subjects')) {
      return collection(DEMO_SUBJECTS)
    }
    if (url.includes('/assignments')) {
      return collection(DEMO_ASSIGNMENTS)
    }
    if (url.includes('/study_materials')) {
      return collection([])
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

describe('token storage', () => {
  it('writes a 0600 file when the keyring is not used and reads it back', () => {
    const storage = saveToken('  token-abc  ', { useKeyring: false })
    expect(storage).toBe('file')

    const path = tokenFilePath()
    expect(readFileSync(path, 'utf8')).toBe('token-abc\n')
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(loadToken({ useKeyring: false })).toEqual({ token: 'token-abc', storage: 'file' })
  })

  it('clears the file', () => {
    saveToken('token-abc', { useKeyring: false })
    clearToken()
    expect(loadToken({ useKeyring: false })).toBeUndefined()
  })

  it('ignores empty tokens', () => {
    expect(saveToken('   ', { useKeyring: false })).toBeUndefined()
    expect(loadToken({ useKeyring: false })).toBeUndefined()
  })
})

describe('session remembers the token', () => {
  function session(fetchImpl: typeof fetch): Session {
    return new Session({
      dbPath: join(process.env.XDG_CONFIG_HOME as string, 'cache.db'),
      settingsPath: join(process.env.XDG_CONFIG_HOME as string, 'settings.json'),
      fetchImpl,
    })
  }

  it('stores the token on login and forgets it on logout', async () => {
    const subject = session(api())
    await subject.login('secret-token')

    expect(loadToken()?.token).toBe('secret-token')
    subject.logout()
    expect(loadToken()).toBeUndefined()
  })

  it('restores a stored token without asking again', async () => {
    saveToken('secret-token', { useKeyring: false })

    const subject = session(api())
    await expect(subject.restore()).resolves.toBe(true)
    expect(subject.isLoggedIn).toBe(true)
    // The catalogue is available immediately after restoring.
    expect(subject.dashboard().reviewsAvailable).toBeGreaterThan(0)
  })

  it('forgets a token the server rejects with 401', async () => {
    saveToken('expired-token', { useKeyring: false })

    const subject = session(api({ userStatus: 401 }))
    await expect(subject.restore()).resolves.toBe(false)
    expect(subject.isLoggedIn).toBe(false)
    expect(loadToken({ useKeyring: false })).toBeUndefined()
  })

  it('does nothing when no token was stored', async () => {
    const subject = session(api())
    await expect(subject.restore()).resolves.toBe(false)
  })

  it('never writes the token to the log', async () => {
    const subject = session(api())
    await subject.login('super-secret-value')
    await subject.restore()

    const log = readFileSync(process.env.TSURUKAME_LOG as string, 'utf8')
    expect(log).toContain('login: user fetched')
    expect(log).not.toContain('super-secret-value')
  })
})
