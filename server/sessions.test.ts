import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import WebSocket from 'ws'
import { commandFor, killSession, onSessionExit } from './sessions.js'
import { bootServer, cfg } from './test-helpers.js'

let base: string
let wsBase: string
let server: http.Server

beforeAll(async () => {
  ({ server, base, wsBase } = await bootServer())
})
afterAll(() => server.close())

const spawn = (body: object) =>
  fetch(`${base}/api/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('commandFor: whitelisted kinds, cwd jailed to home', () => {
  it('S-24: rejects kinds outside the whitelist', () => {
    expect(commandFor({ kind: 'rm' } as never, cfg)).toEqual({ error: 'unknown spawn kind' })
  })
  it('S-24: rejects cwd outside the workspace roots', () => {
    expect(commandFor({ kind: 'bash', cwd: '/etc' }, cfg))
      .toEqual({ error: 'cwd outside the workspace roots' })
  })
  it('S-24/S-13: a projects dir configured outside home is a legitimate root', () => {
    const outside = fs.mkdtempSync('/tmp/hbui-projroot-')
    try {
      const r = commandFor({ kind: 'bash', cwd: outside }, { ...cfg, projectsDir: outside })
      expect(r).toMatchObject({ cwd: fs.realpathSync(outside) })
      // ...but only when it IS the configured projects dir
      expect(commandFor({ kind: 'bash', cwd: outside }, cfg))
        .toEqual({ error: 'cwd outside the workspace roots' })
    } finally {
      fs.rmdirSync(outside)
    }
  })
  it('S-24: relative cwd resolves against home, not the server process cwd', () => {
    const name = `.hbui-test-reldir-${process.pid}`
    const dir = path.join(cfg.home, name)
    fs.mkdirSync(dir)
    try {
      const r = commandFor({ kind: 'bash', cwd: name }, cfg)
      expect(r).toEqual({ file: 'bash', args: ['-l'], cwd: fs.realpathSync(dir) })
    } finally {
      fs.rmdirSync(dir)
    }
  })
  it('S-24: a symlink under home escaping the jail is rejected', () => {
    const link = path.join(cfg.home, `.hbui-test-escape-${process.pid}`)
    fs.symlinkSync('/etc', link)
    try {
      expect(commandFor({ kind: 'bash', cwd: link }, cfg))
        .toEqual({ error: 'cwd outside the workspace roots' })
    } finally {
      fs.unlinkSync(link)
    }
  })
  it('S-24: nonexistent cwd is rejected, not passed to spawn', () => {
    expect(commandFor({ kind: 'bash', cwd: path.join(cfg.home, 'no-such-dir-hbui') }, cfg))
      .toEqual({ error: 'cwd does not exist' })
  })
  it('S-24/S-13: task kind needs a command; with one it runs through bash', () => {
    expect(commandFor({ kind: 'task' }, cfg)).toHaveProperty('error')
    expect(commandFor({ kind: 'task', command: '  ' }, cfg)).toHaveProperty('error')
    expect(commandFor({ kind: 'task', command: 'npm test' }, cfg)).toMatchObject({
      file: 'bash', args: ['-lc', 'npm test'],
    })
  })
  it('maps bash to a login shell in the requested cwd', () => {
    expect(commandFor({ kind: 'bash', cwd: cfg.home }, cfg))
      .toEqual({ file: 'bash', args: ['-l'], cwd: cfg.home })
  })
  it('scaffold validates name and stack before resolving new-project.sh', () => {
    expect(commandFor({ kind: 'scaffold', name: 'Bad Name', stack: 'node-ts' }, cfg))
      .toHaveProperty('error')
    expect(commandFor({ kind: 'scaffold', name: 'ok-name', stack: 'node-ts' }, cfg)).toEqual({
      file: path.join(cfg.homeBase, 'bin', 'new-project.sh'),
      args: ['ok-name', 'node-ts'],
      cwd: cfg.home,
      // S-16: the script scaffolds into the server's configured projects dir
      env: { PROJECTS_DIR: cfg.projectsDir },
    })
  })
})

describe('S-24: POST /api/sessions enforces the whitelist', () => {
  it('S-24: non-whitelisted kind → 400 and nothing is spawned', async () => {
    const res = await spawn({ kind: 'rm' })
    expect(res.status).toBe(400)
    const list = await (await fetch(`${base}/api/sessions`)).json()
    expect(list).toEqual([])
  })

  it('S-24: bad cwd → 400 and nothing is spawned', async () => {
    const res = await spawn({ kind: 'bash', cwd: '/etc' })
    expect(res.status).toBe(400)
    expect(await (await fetch(`${base}/api/sessions`)).json()).toEqual([])
  })

  it('S-24/S-13: task kind is rejected on the public route — tasks API only', async () => {
    // an arbitrary command here would bypass the discovered-task validation
    // in POST /api/tasks/:name/run (spec-review finding)
    const res = await spawn({ kind: 'task', command: 'echo hi' })
    expect(res.status).toBe(400)
    expect(await (await fetch(`${base}/api/sessions`)).json()).toEqual([])
  })
})

describe('spawn + attach round-trip over a real PTY', () => {
  it('spawns bash, attaches by id, echoes input, lists the session', async () => {
    const res = await spawn({ kind: 'bash', cwd: cfg.home })
    expect(res.status).toBe(201)
    const { id } = await res.json()
    expect(typeof id).toBe('string')

    const list = await (await fetch(`${base}/api/sessions`)).json()
    expect(list).toMatchObject([{ id, kind: 'bash', status: 'running' }])

    const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
    const sawEcho = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no echo within 15s')), 15000)
      let out = ''
      ws.on('message', (data: Buffer, isBinary: boolean) => {
        if (!isBinary && data.toString().startsWith('{')) return // control frames
        out += data.toString()
        if (out.includes('HBUI_OK')) { clearTimeout(timer); resolve() }
      })
      ws.on('open', () => ws.send(JSON.stringify({ type: 'input', data: 'echo HBUI_$(echo OK)\r' })))
      ws.on('error', reject)
    })
    await sawEcho
    ws.close()
  }, 20000)

  it('attaching to an unknown id reports an error and closes', async () => {
    const ws = new WebSocket(`${wsBase}/pty?id=nope`)
    const msg = await new Promise<string>((resolve, reject) => {
      ws.on('message', d => resolve(d.toString()))
      ws.on('error', reject)
      setTimeout(() => reject(new Error('no reply')), 5000)
    })
    expect(JSON.parse(msg)).toMatchObject({ type: 'error' })
  })
})

const spawnId = async (): Promise<string> => {
  const res = await spawn({ kind: 'bash', cwd: cfg.home })
  expect(res.status).toBe(201)
  return (await res.json()).id as string
}

const listIds = async (): Promise<string[]> =>
  ((await (await fetch(`${base}/api/sessions`)).json()) as Array<{ id: string }>).map(s => s.id)

/** Attach and run `input` through the pty, resolving when `marker` echoes back. */
const runInPty = (id: string, input: string, marker: string, timeoutMs = 15000) => {
  const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { ws.close(); reject(new Error(`no ${marker} within ${timeoutMs}ms`)) }, timeoutMs)
    let out = ''
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      if (!isBinary && data.toString().startsWith('{')) return
      out += data.toString()
      if (out.includes(marker)) { clearTimeout(timer); ws.close(); resolve() }
    })
    ws.on('open', () => ws.send(JSON.stringify({ type: 'input', data: input })))
    ws.on('error', reject)
  })
}

describe('S-70: DELETE /api/sessions/:id kills and removes', () => {
  it('S-70: unknown id → 404', async () => {
    const res = await fetch(`${base}/api/sessions/nope`, { method: 'DELETE' })
    expect(res.status).toBe(404)
  })

  it('S-70: kill removes the session from listings and notifies attached clients', async () => {
    const id = await spawnId()
    const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
    const sawExit = new Promise<{ type: string; code: number | null }>((resolve, reject) => {
      setTimeout(() => reject(new Error('no exit frame within 10s')), 10000)
      ws.on('message', (data: Buffer, isBinary: boolean) => {
        if (isBinary || !data.toString().startsWith('{')) return
        const msg = JSON.parse(data.toString())
        if (msg.type === 'exit') resolve(msg)
      })
      ws.on('error', reject)
    })
    await new Promise<void>(r => ws.on('open', () => r()))
    const res = await fetch(`${base}/api/sessions/${id}`, { method: 'DELETE' })
    expect(res.status).toBe(200)
    expect(await listIds()).not.toContain(id) // gone from the registry NOW
    await sawExit
  }, 15000)

  it('S-70: a SIGHUP-ignoring process is SIGKILLed after the escalation window', async () => {
    const id = await spawnId()
    // make the shell immune to SIGHUP, then prove the trap is active
    await runInPty(id, "trap '' HUP; echo TRAP_$(echo SET)\r", 'TRAP_SET')
    const exited = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SIGKILL escalation never landed')), 5000)
      const off = onSessionExit(({ id: exitedId }) => {
        if (exitedId === id) { clearTimeout(timer); off(); resolve() }
      })
    })
    expect(killSession(id, 200)).toBe(true) // shrunk window; the route uses 3 s
    expect(await listIds()).not.toContain(id)
    await exited // only SIGKILL can end it — SIGHUP is trapped
  }, 25000)
})

describe('S-72: PATCH /api/sessions/:id renames', () => {
  it('S-72: a rename shows up in listings; empty string clears it', async () => {
    const id = await spawnId()
    const patch = (name: unknown) => fetch(`${base}/api/sessions/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    const r1 = await patch('  build watcher  ')
    expect(r1.status).toBe(200)
    expect(await r1.json()).toMatchObject({ id, name: 'build watcher' })
    const list = (await (await fetch(`${base}/api/sessions`)).json()) as Array<{ id: string; name: string | null }>
    expect(list.find(s => s.id === id)?.name).toBe('build watcher')
    const r2 = await patch('')
    expect((await r2.json() as { name: string | null }).name).toBeNull()
    expect((await patch(42)).status).toBe(400)
    killSession(id)
  })

  it('S-72: renaming an unknown session → 404', async () => {
    const res = await fetch(`${base}/api/sessions/nope`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    })
    expect(res.status).toBe(404)
  })
})

describe('S-73: OSC sequences from the program update title and cwd', () => {
  it('S-73: OSC 0 sets the listed title; OSC 7 moves the tracked cwd', async () => {
    const id = await spawnId()
    // the default PS1 emits its own OSC 0 on every prompt — silence it so the
    // program-set title is the last one on the stream
    await runInPty(id, "PROMPT_COMMAND=''; PS1='$ '; echo PS_$(echo SET)\r", 'PS_SET')
    await runInPty(id, "printf '\\033]0;HBUI TITLE\\007'; printf '\\033]7;file://x/tmp\\007'; echo OSC_$(echo SENT)\r", 'OSC_SENT')
    // the parser runs on the same output stream — poll the listing briefly
    let info: { title?: string | null; cwd?: string } | undefined
    for (let i = 0; i < 50; i++) {
      const list = (await (await fetch(`${base}/api/sessions`)).json()) as Array<{ id: string; title?: string | null; cwd?: string }>
      info = list.find(s => s.id === id)
      if (info?.title === 'HBUI TITLE' && info?.cwd === '/tmp') break
      await new Promise(r => setTimeout(r, 100))
    }
    expect(info).toMatchObject({ title: 'HBUI TITLE', cwd: '/tmp' })
    killSession(id)
  }, 20000)
})

describe('S-71: POST /api/sessions/:id/clear empties the replay buffer', () => {
  it('S-71: cleared scrollback does not replay; attached clients get the frame', async () => {
    const id = await spawnId()
    await runInPty(id, 'echo BEFORE_$(echo CLEAR)\r', 'BEFORE_CLEAR')
    // hold a live attachment to receive the control frame
    const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
    const sawCleared = new Promise<{ total: number }>((resolve, reject) => {
      setTimeout(() => reject(new Error('no cleared frame within 10s')), 10000)
      ws.on('message', (data: Buffer, isBinary: boolean) => {
        if (isBinary || !data.toString().startsWith('{')) return
        const msg = JSON.parse(data.toString())
        if (msg.type === 'cleared') resolve(msg)
      })
      ws.on('error', reject)
    })
    await new Promise<void>(r => ws.on('open', () => r()))
    const res = await fetch(`${base}/api/sessions/${id}/clear`, { method: 'POST' })
    expect(res.status).toBe(200)
    const cleared = await sawCleared
    ws.close()
    // a fresh attach from offset 0 must not see the pre-clear output
    const ws2 = new WebSocket(`${wsBase}/pty?id=${id}&since=0`)
    const replay = await new Promise<{ attached: { from: number; total: number }; bytes: string }>((resolve, reject) => {
      setTimeout(() => reject(new Error('no attach within 10s')), 10000)
      let attached: { from: number; total: number } | null = null
      let bytes = ''
      ws2.on('message', (data: Buffer, isBinary: boolean) => {
        if (!isBinary && data.toString().startsWith('{')) {
          const msg = JSON.parse(data.toString())
          if (msg.type === 'attached') {
            attached = msg
            // give any replay bytes a beat to arrive, then settle
            setTimeout(() => resolve({ attached: attached!, bytes }), 300)
          }
          return
        }
        bytes += data.toString()
      })
      ws2.on('error', reject)
    })
    ws2.close()
    expect(replay.attached.from).toBeGreaterThanOrEqual(cleared.total)
    expect(replay.bytes).not.toContain('BEFORE_CLEAR')
    killSession(id)
  }, 20000)
})
