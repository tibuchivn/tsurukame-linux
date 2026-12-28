// Local sidecar: the UI's only backend. Hosts the session (token, cache, queues)
// so the same code runs under Vite dev, Tauri or Electron.
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'

import { logInfo, logPath } from '../log.js'
import { Session } from './session.js'

const port = Number(process.env.PORT ?? 8787)
const demo = process.argv.includes('--demo')
const uiRoot = resolve(process.env.UI_ROOT ?? 'dist/ui')

function defaultDbPath(): string {
  const base = process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share')
  return join(base, 'tsurukame', 'cache.db')
}

const dbPath = process.env.TSURUKAME_DB ?? defaultDbPath()
mkdirSync(resolve(dbPath, '..'), { recursive: true })
const session = new Session({ demo, dbPath })

// Remember the token across launches: restore the session before the window asks.
if (!demo) {
  void session.restore()
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
}

/** Serves the built SPA, falling back to index.html for client-side routes. */
async function serveStatic(pathname: string, res: import('node:http').ServerResponse): Promise<void> {
  const relative = normalize(pathname).replace(/^([/\\])+/, '')
  const candidate = join(uiRoot, relative === '' ? 'index.html' : relative)
  const safe = candidate.startsWith(uiRoot) ? candidate : join(uiRoot, 'index.html')

  let body: Buffer
  let file = safe
  try {
    body = await readFile(file)
  } catch {
    file = join(uiRoot, 'index.html')
    body = await readFile(file)
  }

  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' })
  res.end(body)
}

interface JsonBody {
  [key: string]: unknown
}

async function readJson(req: import('node:http').IncomingMessage): Promise<JsonBody> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(chunk as Buffer)
  }
  if (chunks.length === 0) {
    return {}
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as JsonBody
  } catch {
    throw new Error('invalid JSON body')
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)

  const send = (status: number, body: unknown): void => {
    const payload = JSON.stringify(body)
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      // The Tauri webview runs on tauri://localhost and calls this loopback API.
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    })
    res.end(payload)
  }

  if (req.method === 'OPTIONS') {
    send(200, {})
    return
  }

  try {
    if (req.method === 'GET' && url.pathname === '/api/state') {
      send(200, {
        demo,
        loggedIn: session.isLoggedIn,
        offline: session.isOffline(),
        syncing: session.syncProgress(),
      })
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/settings') {
      send(200, session.currentSettings())
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const body = await readJson(req)
      const settings = body.settings as Record<string, unknown> | undefined
      send(200, session.updateSettings((settings ?? body) as never))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/login') {
      const body = await readJson(req)
      const token = typeof body.token === 'string' ? body.token.trim() : ''
      if (!demo && token === '') {
        send(400, { error: 'Nhập API token của bạn' })
        return
      }
      await session.login(demo ? 'demo' : token)
      send(200, { ok: true, demo })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/logout') {
      session.logout()
      send(200, { ok: true })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/sync') {
      const result = await session.sync()
      send(200, result)
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      send(200, session.dashboard())
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/queue') {
      const kind = url.searchParams.get('kind') === 'lessons' ? 'lessons' : 'reviews'
      send(200, { kind, items: session.queue(kind) })
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/lesson') {
      const subjectId = Number(url.searchParams.get('subjectId'))
      if (!Number.isInteger(subjectId)) {
        send(400, { error: 'subjectId is required' })
        return
      }
      send(200, session.lessonDetail(subjectId))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/answer') {
      const body = await readJson(req)
      const subjectId = Number(body.subjectId)
      const taskType = body.taskType === 'reading' ? 'reading' : 'meaning'
      const answer = typeof body.answer === 'string' ? body.answer : ''
      if (!Number.isInteger(subjectId)) {
        send(400, { error: 'subjectId is required' })
        return
      }
      send(200, session.answer(subjectId, taskType, answer))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/lesson/start') {
      const body = await readJson(req)
      const assignmentId = Number(body.assignmentId)
      if (!Number.isInteger(assignmentId)) {
        send(400, { error: 'assignmentId is required' })
        return
      }
      send(200, await session.startLesson(assignmentId))
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/stats') {
      send(200, session.stats())
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/hanviet') {
      const word = url.searchParams.get('word') ?? ''
      // `remote=1`: allowed to ask Mazii when the bundled dictionary has no entry. The fast
      // path (preloading the next question) leaves it off, so normal review traffic never
      // reaches the network.
      const remote = url.searchParams.get('remote') === '1'
      const entry = remote ? await session.hanVietOnline(word) : session.hanViet(word)
      send(200, {
        word,
        han: entry?.han ?? null,
        reading: entry?.reading ?? null,
        mean: entry?.mean ?? null,
      })
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/browse') {
      const levelParam = url.searchParams.get('level')
      const level = levelParam === null || levelParam === '' ? undefined : Number(levelParam)
      send(200, {
        items: session.browse({
          query: url.searchParams.get('q') ?? '',
          level: Number.isInteger(level) ? (level as number) : undefined,
        }),
      })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/study-materials') {
      const raw = (await readJson(req)) as Record<string, unknown>
      const subjectId = Number(raw.subjectId)
      if (!Number.isInteger(subjectId)) {
        send(400, { error: 'subjectId is required' })
        return
      }
      try {
        const saved = await session.updateStudyMaterials(subjectId, {
          meaningNote: typeof raw.meaningNote === 'string' ? raw.meaningNote : undefined,
          meaningSynonyms: Array.isArray(raw.meaningSynonyms)
            ? raw.meaningSynonyms.filter((synonym): synonym is string => typeof synonym === 'string')
            : undefined,
        })
        send(200, saved)
      } catch (error) {
        send(502, { error: error instanceof Error ? error.message : String(error) })
      }
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/subject') {
      const subjectId = Number(url.searchParams.get('subjectId'))
      if (!Number.isInteger(subjectId)) {
        send(400, { error: 'subjectId is required' })
        return
      }
      send(200, session.subjectDetail(subjectId))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/review/start') {
      send(200, session.startReview())
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/review/state') {
      send(200, session.reviewState())
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/review/answer') {
      const body = await readJson(req)
      const answer = typeof body.answer === 'string' ? body.answer : ''
      send(200, session.reviewAnswer(answer))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/review/override') {
      send(200, session.reviewOverride())
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/review/undo') {
      send(200, session.reviewUndo())
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/review/wrapup') {
      send(200, session.reviewWrapUp())
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/review/summary') {
      send(200, session.reviewSummary())
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/review/end') {
      session.endReview()
      send(200, { ok: true })
      return
    }

    if (!url.pathname.startsWith('/api')) {
      await serveStatic(url.pathname, res)
      return
    }

    send(404, { error: `no route for ${req.method} ${url.pathname}` })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const status = /401|Unauthorized|token/i.test(message) ? 401 : 500
    send(status, { error: message })
  }
})

server.listen(port, '127.0.0.1', () => {
  logInfo('sidecar listening', {
    url: `http://127.0.0.1:${port}`,
    demo,
    node: process.version,
    db: dbPath,
    log: logPath(),
  })
})

// If the desktop shell exits without a clean shutdown, this process is reparented
// (to init or to a session subreaper). Exit then, rather than lingering as an
// orphan that keeps port 8787 busy and makes the next launch talk to a stale session.
const initialParentPid = process.ppid
setInterval(() => {
  if (process.ppid !== initialParentPid) {
    process.exit(0)
  }
}, 2000)
