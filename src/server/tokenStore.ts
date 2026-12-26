// Remembers the API token so the desktop app does not ask for it on every launch.
// Preference order: the session keyring (secret-tool / libsecret), then a 0600 file in
// $XDG_CONFIG_HOME/tsurukame/token. The token is never logged.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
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

/**
 * Short, non-reversible fingerprint for logs: length plus the first 8 hex of the sha256.
 * Enough to tell "the stored token is the one I just typed" from "it is a different one"
 * without ever writing the token itself to the log.
 */
export function tokenFingerprint(token: string): string {
  const trimmed = token.trim()
  return `${trimmed.length}:${createHash('sha256').update(trimmed).digest('hex').slice(0, 8)}`
}

export function tokenFilePath(): string {
  const base = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config')
  return join(base, 'tsurukame', 'token')
}

let cachedSecretTool: string | null | undefined

/**
 * Locates `secret-tool` ourselves: `secret-tool --version` exits 2 (it only prints usage),
 * so probing it with a flag silently disabled the keyring and every token fell back to a
 * plaintext file. `TSURUKAME_NO_KEYRING=1` keeps tests away from the real keyring.
 */
export function secretToolPath(): string | undefined {
  if (process.env.TSURUKAME_NO_KEYRING === '1') {
    return undefined
  }
  if (cachedSecretTool !== undefined) {
    return cachedSecretTool ?? undefined
  }

  const candidates = [
    '/usr/bin/secret-tool',
    '/usr/local/bin/secret-tool',
    '/bin/secret-tool',
    ...(process.env.PATH ?? '')
      .split(':')
      .filter((dir) => dir !== '')
      .map((dir) => join(dir, 'secret-tool')),
  ]

  const found = candidates.find((candidate) => {
    try {
      return statSync(candidate).isFile()
    } catch {
      return false
    }
  })
  cachedSecretTool = found ?? null
  return found
}

function keyringStore(token: string): boolean {
  const tool = secretToolPath()
  if (tool === undefined) {
    return false
  }
  const result = spawnSync(
    tool,
    ['store', `--label=${KEYRING_LABEL}`, 'service', KEYRING_SERVICE, 'account', KEYRING_ACCOUNT],
    { input: token, encoding: 'utf8' },
  )
  return result.status === 0
}

function keyringLoad(): string | undefined {
  const tool = secretToolPath()
  if (tool === undefined) {
    return undefined
  }
  const result = spawnSync(
    tool,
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
  const tool = secretToolPath()
  if (tool === undefined) {
    return
  }
  spawnSync(tool, ['clear', 'service', KEYRING_SERVICE, 'account', KEYRING_ACCOUNT], {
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
  if (useKeyring && keyringStore(trimmed)) {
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
  if (useKeyring) {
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
  keyringClear()
  removeTokenFile()
}
