import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import * as pty from 'node-pty'
import { WebSocketServer, WebSocket } from 'ws'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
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
}

const sessions = new Map<string, Session>()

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
  const session: Session = { id: randomUUID(), kind: spawnReq.kind, cwd: cmd.cwd, status: 'running', proc }
  sessions.set(session.id, session)
  proc.onExit(() => { session.status = 'exited' })
  res.status(201).json({ id: session.id, kind: session.kind, cwd: session.cwd, status: session.status })
})

export function attachPtyServer(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/pty' })
  // ws re-emits the http server's 'error' events on wss; without a listener
  // that emit throws and kills the process before server error handlers run.
  wss.on('error', err => console.error(`pty websocket error: ${err.message}`))
  wss.on('connection', (ws, req) => {
    const id = new URL(req.url ?? '', 'http://localhost').searchParams.get('id')
    const session = id ? sessions.get(id) : undefined
    if (!session || session.status === 'exited') {
      ws.send(JSON.stringify({ type: 'error', message: 'unknown or exited session' }))
      ws.close()
      return
    }
    const { proc } = session
    const onData = proc.onData(d => {
      if (ws.readyState === WebSocket.OPEN) ws.send(Buffer.from(d, 'utf8'))
    })
    const onExit = proc.onExit(({ exitCode }) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'exit', code: exitCode }))
        ws.close()
      }
    })
    ws.on('message', raw => {
      let msg: { type?: string; data?: string; cols?: number; rows?: number }
      try { msg = JSON.parse(raw.toString()) } catch { return }
      if (msg.type === 'input' && typeof msg.data === 'string') proc.write(msg.data)
      else if (msg.type === 'resize' && msg.cols && msg.rows && msg.cols > 0 && msg.rows > 0)
        proc.resize(msg.cols, msg.rows)
    })
    // Interim lifetime rule until durable attach (S-6/T-3): the attached
    // client owns the session; detaching ends it.
    ws.on('close', () => {
      onData.dispose()
      onExit.dispose()
      if (session.status === 'running') { proc.kill(); session.status = 'exited' }
    })
  })
}
