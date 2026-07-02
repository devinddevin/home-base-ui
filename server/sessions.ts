import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import * as pty from 'node-pty'
import { WebSocketServer, WebSocket } from 'ws'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import { OutputBuffer } from './buffer.js'
import { validateNewProject } from './projects.js'
import type { SessionInfo, SpawnKind } from './types.js'

export interface SpawnRequest {
  kind: SpawnKind
  cwd?: string
  name?: string
  stack?: string
  cols?: number
  rows?: number
}

export function commandFor(
  req: SpawnRequest, cfg: Config = CONFIG,
): { file: string; args: string[]; cwd: string } | { error: string } {
  // Jail must hold against symlinks and relative paths: anchor to home, then
  // compare realpaths so a link under $HOME can't point the session outside it.
  let cwd: string
  let home: string
  try {
    home = fs.realpathSync(cfg.home)
    cwd = fs.realpathSync(path.resolve(cfg.home, req.cwd ?? cfg.home))
  } catch {
    return { error: 'cwd does not exist' }
  }
  if (cwd !== home && !cwd.startsWith(home + path.sep)) return { error: 'cwd outside home' }
  switch (req.kind) {
    case 'bash': return { file: 'bash', args: ['-l'], cwd }
    case 'claude': return { file: 'claude', args: [], cwd }
    case 'task': return { error: 'task sessions land with the tasks API' }
    case 'scaffold': {
      const err = validateNewProject(req.name, req.stack)
      if (err) return { error: err }
      return { file: path.join(cfg.homeBase, 'bin', 'new-project.sh'), args: [req.name!, req.stack!], cwd: cfg.home }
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
}

const sessions = new Map<string, Session>()

const REPLAY_CHUNK = 256 * 1024

function sendExit(ws: WebSocket, code: number | null): void {
  if (ws.readyState !== WebSocket.OPEN) return
  ws.send(JSON.stringify({ type: 'exit', code }))
  ws.close()
}

export function listSessions(): SessionInfo[] {
  return [...sessions.values()].map(({ id, kind, cwd, status }) => ({ id, kind, cwd, status }))
}

export const sessionsRouter = Router()

sessionsRouter.get('/sessions', (_req, res) => res.json(listSessions()))

sessionsRouter.post('/sessions', (req, res) => {
  const spawnReq = req.body as SpawnRequest
  const cmd = commandFor(spawnReq)
  if ('error' in cmd) return res.status(400).json({ error: cmd.error })
  let proc: pty.IPty
  try {
    proc = pty.spawn(cmd.file, cmd.args, {
      cwd: cmd.cwd, cols: spawnReq.cols ?? 80, rows: spawnReq.rows ?? 24,
      name: 'xterm-256color', env: process.env as Record<string, string>,
    })
  } catch (e) {
    return res.status(400).json({ error: `spawn failed: ${(e as Error).message}` })
  }
  const session: Session = {
    id: randomUUID(), kind: spawnReq.kind, cwd: cmd.cwd, status: 'running', proc,
    buffer: new OutputBuffer(), sockets: new Set(), exitCode: null,
  }
  sessions.set(session.id, session)
  // One pty subscription per session: the buffer is the source of truth for
  // replay (S-6/S-22); attached sockets get the same bytes live.
  proc.onData(d => {
    const b = Buffer.from(d, 'utf8')
    session.buffer.push(b)
    for (const ws of session.sockets) if (ws.readyState === WebSocket.OPEN) ws.send(b)
  })
  proc.onExit(({ exitCode }) => {
    session.status = 'exited'
    session.exitCode = exitCode
    for (const ws of session.sockets) sendExit(ws, exitCode)
  })
  res.status(201).json({ id: session.id, kind: session.kind, cwd: session.cwd, status: session.status })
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
      // Only a dead pty rejects input — future non-running states (waiting,
      // idle: S-9/T-4) must still accept keystrokes.
      if (session.status === 'exited') return
      if (msg.type === 'input' && typeof msg.data === 'string') session.proc.write(msg.data)
      else if (msg.type === 'resize' && msg.cols && msg.rows && msg.cols > 0 && msg.rows > 0)
        session.proc.resize(msg.cols, msg.rows)
    })
    // Durable sessions (S-6/S-22): detach only unsubscribes; the pty lives on.
    ws.on('close', () => session.sockets.delete(ws))
  })
}
