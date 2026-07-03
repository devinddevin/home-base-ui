import { Router, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import * as pty from 'node-pty'
import { WebSocketServer, WebSocket } from 'ws'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import { OutputBuffer } from './buffer.js'
import { createOscParser } from './osc.js'
import { validateNewProject } from './projects.js'
import type { SessionInfo, SpawnKind } from './types.js'

export interface SpawnRequest {
  kind: SpawnKind
  cwd?: string
  name?: string
  stack?: string
  command?: string
  cols?: number
  rows?: number
}

export function commandFor(
  req: SpawnRequest, cfg: Config = CONFIG,
): { file: string; args: string[]; cwd: string; env?: Record<string, string> } | { error: string } {
  // Jail must hold against symlinks and relative paths: anchor to the
  // workspace roots (home, plus the configured projects dir — which may
  // legitimately live outside $HOME), comparing realpaths so a link can't
  // point the session outside them.
  let cwd: string
  try {
    cwd = fs.realpathSync(path.resolve(cfg.home, req.cwd ?? cfg.home))
  } catch {
    return { error: 'cwd does not exist' }
  }
  const roots: string[] = []
  for (const root of [cfg.home, cfg.projectsDir]) {
    try { roots.push(fs.realpathSync(root)) } catch { /* unconfigured root */ }
  }
  if (!roots.some(r => cwd === r || cwd.startsWith(r + path.sep))) {
    return { error: 'cwd outside the workspace roots' }
  }
  switch (req.kind) {
    case 'bash': return { file: 'bash', args: ['-l'], cwd }
    case 'claude': return { file: 'claude', args: [], cwd }
    case 'task':
      // S-13: task terminals run one command; only the tasks API sends these
      return typeof req.command === 'string' && req.command.trim().length > 0
        ? { file: 'bash', args: ['-lc', req.command], cwd }
        : { error: 'task sessions need a command (use the tasks API)' }
    case 'scaffold': {
      const err = validateNewProject(req.name, req.stack)
      if (err) return { error: err }
      return {
        file: path.join(cfg.homeBase, 'bin', 'new-project.sh'),
        args: [req.name!, req.stack!],
        cwd: cfg.home,
        // S-16: the script scaffolds into the server's configured projects dir
        env: { PROJECTS_DIR: cfg.projectsDir },
      }
    }
    default: return { error: 'unknown spawn kind' }
  }
}

interface Session {
  id: string
  kind: SpawnKind
  cwd: string
  status: SessionInfo['status']
  proc: pty.IPty
  buffer: OutputBuffer
  sockets: Set<WebSocket>
  exitCode: number | null
  title: string | null // S-73: OSC 0/2
  name: string | null // S-72: manual rename
  lastOutputAt: number | null // S-74
  killTimer?: ReturnType<typeof setTimeout> // S-70: SIGHUP→SIGKILL escalation
  activityTimer?: ReturnType<typeof setTimeout> // S-74: throttled broadcast
}

const sessions = new Map<string, Session>()

const REPLAY_CHUNK = 256 * 1024
const EXITED_RETAIN = 20
const ACTIVITY_THROTTLE_MS = 500

// S-5/S-8 ride on this channel — status changes push here, nobody polls.
const eventClients = new Set<Response>()

const infoOf = ({ id, kind, cwd, status, title, name, lastOutputAt }: Session): SessionInfo =>
  ({ id, kind, cwd, status, title, name, lastOutputAt })

function broadcast(frame: string): void {
  for (const res of eventClients) res.write(frame)
}

const broadcastSession = (s: Session) => broadcast(`data: ${JSON.stringify(infoOf(s))}\n\n`)

function setStatus(session: Session, status: SessionInfo['status']): void {
  if (session.status === status) return
  session.status = status
  broadcastSession(session)
}

function sendExit(ws: WebSocket, code: number | null): void {
  if (ws.readyState !== WebSocket.OPEN) return
  ws.send(JSON.stringify({ type: 'exit', code }))
  ws.close()
}

export function listSessions(): SessionInfo[] {
  return [...sessions.values()].map(infoOf)
}

/** S-13: the tasks API needs to know when its task sessions finish.
 * Returns an unsubscribe so a caller with a shorter life than the process
 * (test routers) can detach instead of leaking into the module array. */
type ExitListener = (info: { id: string; exitCode: number | null }) => void
const exitListeners: ExitListener[] = []
export function onSessionExit(cb: ExitListener): () => void {
  exitListeners.push(cb)
  return () => {
    const i = exitListeners.indexOf(cb)
    if (i !== -1) exitListeners.splice(i, 1)
  }
}

/** Programmatic spawn — the POST route and the tasks API share it. */
export function spawnSessionProc(
  spawnReq: SpawnRequest, cfg: Config = CONFIG,
): { session: SessionInfo } | { error: string } {
  const cmd = commandFor(spawnReq, cfg)
  if ('error' in cmd) return { error: cmd.error }
  let proc: pty.IPty
  try {
    proc = pty.spawn(cmd.file, cmd.args, {
      cwd: cmd.cwd, cols: spawnReq.cols ?? 80, rows: spawnReq.rows ?? 24,
      name: 'xterm-256color',
      env: { ...(process.env as Record<string, string>), ...cmd.env },
    })
  } catch (e) {
    return { error: `spawn failed: ${(e as Error).message}` }
  }
  const session: Session = {
    id: randomUUID(), kind: spawnReq.kind, cwd: cmd.cwd, status: 'running', proc,
    buffer: new OutputBuffer(), sockets: new Set(), exitCode: null,
    title: null, name: null, lastOutputAt: null,
  }
  sessions.set(session.id, session)
  // The tree renders from the SSE mirror (S-5), so creation must push too.
  broadcastSession(session)
  // S-73: program-set titles and cwd updates ride the same output stream.
  const osc = createOscParser({
    onTitle: t => {
      const title = t.length > 0 ? t : null
      if (title === session.title || !sessions.has(session.id)) return
      session.title = title
      broadcastSession(session)
    },
    onCwd: p => {
      if (p === session.cwd || !sessions.has(session.id)) return
      session.cwd = p
      broadcastSession(session)
    },
  })
  // One pty subscription per session: the buffer is the source of truth for
  // replay (S-6/S-22); attached sockets get the same bytes live.
  proc.onData(d => {
    const b = Buffer.from(d, 'utf8')
    session.buffer.push(b)
    for (const ws of session.sockets) if (ws.readyState === WebSocket.OPEN) ws.send(b)
    osc.feed(b)
    // S-74: stamp activity; broadcast at most once per throttle window so a
    // chatty build doesn't turn the SSE stream into a firehose
    session.lastOutputAt = Date.now()
    if (!session.activityTimer) {
      session.activityTimer = setTimeout(() => {
        session.activityTimer = undefined
        if (sessions.has(session.id) && session.status !== 'exited') broadcastSession(session)
      }, ACTIVITY_THROTTLE_MS)
      session.activityTimer.unref?.()
    }
  })
  proc.onExit(({ exitCode }) => {
    // a kill in flight (S-70) may have escalation pending and the session
    // already out of the registry — clean up, but never resurrect it on SSE
    if (session.killTimer) { clearTimeout(session.killTimer); session.killTimer = undefined }
    if (session.activityTimer) { clearTimeout(session.activityTimer); session.activityTimer = undefined }
    session.exitCode = exitCode
    const removed = !sessions.has(session.id)
    if (removed) session.status = 'exited'
    else setStatus(session, 'exited')
    for (const ws of session.sockets) sendExit(ws, exitCode)
    for (const cb of exitListeners) cb({ id: session.id, exitCode })
    if (removed) return
    // Lifecycle policy (deferred here from T-3): keep recent exited sessions
    // for scrollback, drop the oldest beyond the cap so buffers are freed.
    const exited = [...sessions.values()].filter(s => s.status === 'exited')
    for (const old of exited.slice(0, Math.max(0, exited.length - EXITED_RETAIN))) {
      sessions.delete(old.id)
      broadcast(`event: removed\ndata: ${JSON.stringify({ id: old.id })}\n\n`)
    }
  })
  return { session: infoOf(session) }
}

/** S-70: kill = remove now, SIGHUP the pty, SIGKILL if it lingers past the
 * escalation window. Exported so tests can shrink the window; the DELETE
 * route uses the spec's 3 s. Returns false for an unknown id. */
export const KILL_ESCALATE_MS = 3000
export function killSession(id: string, escalateMs = KILL_ESCALATE_MS): boolean {
  const s = sessions.get(id)
  if (!s) return false
  sessions.delete(id)
  broadcast(`event: removed\ndata: ${JSON.stringify({ id })}\n\n`)
  if (s.activityTimer) { clearTimeout(s.activityTimer); s.activityTimer = undefined }
  if (s.status !== 'exited') {
    // an exited session's sockets already got their real exit frame — only a
    // live kill notifies, and with null (killed, no code) (judge finding)
    for (const ws of s.sockets) sendExit(ws, null)
    s.sockets.clear()
    try { s.proc.kill('SIGHUP') } catch { /* already gone */ }
    s.killTimer = setTimeout(() => {
      try { s.proc.kill('SIGKILL') } catch { /* exited in the window */ }
    }, escalateMs)
    s.killTimer.unref?.()
  }
  return true
}

export const sessionsRouter = Router()

sessionsRouter.get('/sessions', (_req, res) => res.json(listSessions()))

sessionsRouter.post('/sessions', (req, res) => {
  const spawnReq = req.body as SpawnRequest
  // 'task' spawns carry an arbitrary command string; only the tasks API —
  // which validates the command against the project's discovered tasks —
  // may create them. The route enforces what commandFor's comment promises.
  if (spawnReq?.kind === 'task') {
    return res.status(400).json({ error: 'task sessions are created via the tasks API' })
  }
  const result = spawnSessionProc(spawnReq)
  if ('error' in result) return res.status(400).json({ error: result.error })
  res.status(201).json(result.session)
})

// S-70: kill — the route wraps killSession with the spec's escalation window
sessionsRouter.delete('/sessions/:id', (req, res) => {
  if (!killSession(req.params.id)) return res.status(404).json({ error: 'unknown session' })
  res.json({ ok: true })
})

// S-72: manual rename — wins over OSC titles for the session's lifetime;
// an empty string clears the rename (back to derived labels)
sessionsRouter.patch('/sessions/:id', (req, res) => {
  const s = sessions.get(req.params.id)
  if (!s) return res.status(404).json({ error: 'unknown session' })
  const raw = (req.body as { name?: unknown } | undefined)?.name
  if (typeof raw !== 'string') return res.status(400).json({ error: 'name must be a string' })
  const name = raw.trim().slice(0, 80)
  s.name = name.length > 0 ? name : null
  broadcastSession(s)
  res.json(infoOf(s))
})

// S-71: clear buffer — server-side, so a later reattach can't replay the
// cleared scrollback; attached clients get a control frame to reset their
// terminal and resume offset accounting at the new stream start
sessionsRouter.post('/sessions/:id/clear', (req, res) => {
  const s = sessions.get(req.params.id)
  if (!s) return res.status(404).json({ error: 'unknown session' })
  s.buffer.clear()
  const frame = JSON.stringify({ type: 'cleared', total: s.buffer.total })
  for (const ws of s.sockets) if (ws.readyState === WebSocket.OPEN) ws.send(frame)
  res.json({ ok: true })
})

/** Live session-event stream (SSE): a snapshot on connect, then every status change. */
sessionsRouter.get('/sessions/events', (req, res) => {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  })
  res.write(`event: snapshot\ndata: ${JSON.stringify(listSessions())}\n\n`)
  eventClients.add(res)
  const drop = () => eventClients.delete(res)
  req.on('close', drop)
  res.on('error', drop) // a write racing a client abort must not crash the server
})

/** The sessions a Notification for `cwd` should flip: claude sessions there
 * when any exist, otherwise every running session there (claude may have been
 * launched by hand inside a tracked bash terminal). */
export function hookTargets<S extends Pick<Session, 'cwd' | 'status' | 'kind'>>(
  all: Iterable<S>, cwd: string,
): S[] {
  const running = [...all].filter(s => s.cwd === cwd && s.status === 'running')
  const claude = running.filter(s => s.kind === 'claude')
  return claude.length > 0 ? claude : running
}

/** Claude Code Notification hook lands here; payload carries the session's cwd.
 * Matching is realpath-based — session cwds are stored realpath'd. */
sessionsRouter.post('/hooks/claude', (req, res) => {
  let cwd: string | null = null
  if (req.body?.hook_event_name === 'Notification' && typeof req.body?.cwd === 'string') {
    try { cwd = fs.realpathSync(path.resolve(req.body.cwd)) } catch { /* stays null */ }
  }
  const matches = cwd ? hookTargets(sessions.values(), cwd) : []
  if (matches.length === 0) {
    // S-25: accepted, logged, nothing changes
    console.log(`hook: no running session for cwd ${req.body?.cwd ?? '(none)'}`)
    return res.status(204).end()
  }
  for (const s of matches) setStatus(s, 'waiting')
  res.json({ updated: matches.length })
})

export function attachPtyServer(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/pty' })
  // ws re-emits the http server's 'error' events on wss; without a listener
  // that emit throws and kills the process before server error handlers run.
  wss.on('error', err => console.error(`pty websocket error: ${err.message}`))
  wss.on('connection', (ws, req) => {
    const params = new URL(req.url ?? '', 'http://localhost').searchParams
    const id = params.get('id')
    const session = id ? sessions.get(id) : undefined
    if (!session) {
      ws.send(JSON.stringify({ type: 'error', message: 'unknown session' }))
      ws.close()
      return
    }
    // Replay-then-subscribe is gap- and duplicate-free because both happen in
    // this synchronous block: pty data events can only be delivered after it
    // returns, and ws frames are sent in call order. `from` tells the client
    // the absolute offset the replay starts at — its offset counter must
    // resume there, and from > since means evicted bytes were lost.
    const sinceRaw = Number(params.get('since') ?? 0)
    const since = Number.isFinite(sinceRaw) ? sinceRaw : 0
    const from = Math.min(Math.max(since, session.buffer.start), session.buffer.total)
    const replay = session.buffer.readFrom(since)
    ws.send(JSON.stringify({ type: 'attached', status: session.status, from, total: session.buffer.total }))
    for (let i = 0; i < replay.length; i += REPLAY_CHUNK) ws.send(replay.subarray(i, i + REPLAY_CHUNK))
    if (session.status === 'exited') {
      sendExit(ws, session.exitCode)
      return
    }
    session.sockets.add(ws)
    ws.on('message', raw => {
      let msg: { type?: string; data?: string; cols?: number; rows?: number }
      try { msg = JSON.parse(raw.toString()) } catch { return }
      // Only a dead pty rejects input — waiting/idle still accept keystrokes.
      // exited rejects input; a killed session (S-70: removed from the
      // registry, pty still dying) must not resurrect in the SSE mirror via
      // the waiting→running broadcast below (review finding)
      if (session.status === 'exited' || !sessions.has(session.id)) return
      if (msg.type === 'input' && typeof msg.data === 'string') {
        // S-9: answering a waiting session puts it back to work
        if (session.status === 'waiting') setStatus(session, 'running')
        session.proc.write(msg.data)
      }
      else if (msg.type === 'resize' && msg.cols && msg.rows && msg.cols > 0 && msg.rows > 0)
        session.proc.resize(msg.cols, msg.rows)
    })
    // Durable sessions (S-6/S-22): detach only unsubscribes; the pty lives on.
    ws.on('close', () => session.sockets.delete(ws))
  })
}
