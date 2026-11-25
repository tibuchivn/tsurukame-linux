// Remembers the API token so the desktop app does not ask for it on every launch.
// Preference order: the session keyring (secret-tool / libsecret), then a 0600 file in
// $XDG_CONFIG_HOME/tsurukame/token. The token is never logged.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const KEYRING_SERVICE = 'tsurukame'
const KEYRING_ACCOUNT = 'wanikani-api-token'
const KEYRING_LABEL = 'Tsurukame WaniKani API token'

export type TokenStorage = 'keyring' | 'file'

export interface StoredToken {
  token: string
  storage: TokenStorage
}

export function tokenFilePath(): string {
  const base = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config')
  return join(base, 'tsurukame', 'token')
}

/**
 * `TSURUKAME_NO_KEYRING=1` keeps tests (and one-off scripts) away from the real
 * keyring, which would otherwise be overwritten by a throwaway token.
 */
function keyringAvailable(): boolean {
  if (process.env.TSURUKAME_NO_KEYRING === '1') {
    return false
  }
  const result = spawnSync('secret-tool', ['--version'], { encoding: 'utf8' })
  return result.status === 0
}

function keyringStore(token: string): boolean {
  const result = spawnSync(
    'secret-tool',
    ['store', `--label=${KEYRING_LABEL}`, 'service', KEYRING_SERVICE, 'account', KEYRING_ACCOUNT],
    { input: token, encoding: 'utf8' },
  )
  return result.status === 0
}

function keyringLoad(): string | undefined {
  const result = spawnSync(
    'secret-tool',
    ['lookup', 'service', KEYRING_SERVICE, 'account', KEYRING_ACCOUNT],
    { encoding: 'utf8' },
  )
  if (result.status !== 0) {
    return undefined
  }
  const token = (result.stdout ?? '').trim()
  return token === '' ? undefined : token
}

function keyringClear(): void {
  spawnSync('secret-tool', ['clear', 'service', KEYRING_SERVICE, 'account', KEYRING_ACCOUNT], {
    encoding: 'utf8',
  })
}

/** Stores the token, preferring the keyring. Returns where it landed, or undefined. */
export function saveToken(
  token: string,
  options: { useKeyring?: boolean } = {},
): TokenStorage | undefined {
  const trimmed = token.trim()
  if (trimmed === '') {
    return undefined
  }

  const useKeyring = options.useKeyring ?? true
  if (useKeyring && keyringAvailable() && keyringStore(trimmed)) {
    // A stale plaintext copy from an earlier run would defeat the keyring.
    removeTokenFile()
    return 'keyring'
  }

  try {
    const path = tokenFilePath()
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${trimmed}\n`, { encoding: 'utf8', mode: 0o600 })
    chmodSync(path, 0o600)
    return 'file'
  } catch {
    return undefined
  }
}

export function loadToken(options: { useKeyring?: boolean } = {}): StoredToken | undefined {
  const useKeyring = options.useKeyring ?? true
  if (useKeyring && keyringAvailable()) {
    const fromKeyring = keyringLoad()
    if (fromKeyring !== undefined) {
      return { token: fromKeyring, storage: 'keyring' }
    }
  }

  try {
    const path = tokenFilePath()
    if (!existsSync(path)) {
      return undefined
    }
    const token = readFileSync(path, 'utf8').trim()
    return token === '' ? undefined : { token, storage: 'file' }
  } catch {
    return undefined
  }
}

function removeTokenFile(): void {
  try {
    rmSync(tokenFilePath(), { force: true })
  } catch {
    // Nothing to remove.
  }
}

export function clearToken(): void {
  if (keyringAvailable()) {
    keyringClear()
  }
  removeTokenFile()
}
