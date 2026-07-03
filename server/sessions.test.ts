import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import WebSocket from 'ws'
import { commandFor } from './sessions.js'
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
