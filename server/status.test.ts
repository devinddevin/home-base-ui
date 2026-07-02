import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import WebSocket from 'ws'
import { hookTargets } from './sessions.js'
import { bootServer, cfg, spawnBash as spawnBashAt } from './test-helpers.js'

let base: string
let wsBase: string
let server: http.Server

beforeAll(async () => {
  ({ server, base, wsBase } = await bootServer())
})
afterAll(() => server.close())

const spawnBash = () => spawnBashAt(base)

const hook = (body: object) =>
  fetch(`${base}/api/hooks/claude`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const statusOf = async (id: string): Promise<string | undefined> => {
  const list = await (await fetch(`${base}/api/sessions`)).json()
  return list.find((s: { id: string }) => s.id === id)?.status
}

/** Subscribe to /api/events; collect parsed `data:` payloads. */
function subscribe() {
  const events: { id?: string; status?: string }[] = []
  const ctrl = new AbortController()
  const ready = fetch(`${base}/api/sessions/events`, { signal: ctrl.signal }).then(res => {
    const reader = res.body!.getReader()
    const dec = new TextDecoder()
    let buf = ''
    void (async () => {
      for (;;) {
        const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
        if (done) return
        buf += dec.decode(value, { stream: true })
        let idx
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          const data = frame.split('\n').find(l => l.startsWith('data: '))?.slice(6)
          if (data) events.push(JSON.parse(data))
        }
      }
    })()
    return res
  })
  const waitForEvent = (pred: (e: { id?: string; status?: string }) => boolean, ms = 5000) =>
    new Promise<void>((res, rej) => {
      const t0 = Date.now()
      const poll = () => {
        if (events.some(pred)) return res()
        if (Date.now() - t0 > ms) return rej(new Error(`no matching event; got ${JSON.stringify(events)}`))
        setTimeout(poll, 50)
      }
      poll()
    })
  return { ready, events, waitForEvent, close: () => ctrl.abort() }
}

describe('S-25: hook POST with unknown cwd', () => {
  it('returns 204 and changes no session state', async () => {
    const id = await spawnBash()
    const res = await hook({ cwd: '/nowhere/at/all', hook_event_name: 'Notification' })
    expect(res.status).toBe(204)
    expect(await statusOf(id)).toBe('running')
  })

  it('non-Notification events never flip status', async () => {
    const id = await spawnBash()
    const res = await hook({ cwd: cfg.home, hook_event_name: 'Stop' })
    expect(res.status).toBe(204)
    expect(await statusOf(id)).toBe('running')
  })
})

describe('S-8: a claude session outranks bystander terminals at the same cwd', () => {
  const s = (kind: string, status = 'running') => ({ kind, status, cwd: '/p' }) as never
  it('flips only claude sessions when one exists', () => {
    const [bash, claude] = [s('bash'), s('claude')]
    expect(hookTargets([bash, claude], '/p')).toEqual([claude])
  })
  it('falls back to all running sessions when no claude session exists', () => {
    const [a, b] = [s('bash'), s('bash')]
    expect(hookTargets([a, b, s('bash', 'exited')], '/p')).toEqual([a, b])
  })
  it('matches nothing at other cwds', () => {
    expect(hookTargets([s('claude')], '/elsewhere')).toEqual([])
  })
})

describe('S-8: hook cwd matching is realpath-based', () => {
  it('a symlinked cwd still maps to its tracked session', async () => {
    const link = path.join(cfg.home, `.hbui-hook-link-${process.pid}`)
    fs.symlinkSync(cfg.home, link)
    try {
      const id = await spawnBash()
      const res = await hook({ cwd: link, hook_event_name: 'Notification' })
      expect(res.status).toBe(200)
      expect(await statusOf(id)).toBe('waiting')
    } finally {
      fs.unlinkSync(link)
    }
  })
})

describe('exited sessions are capped, not hoarded', () => {
  it('only the most recent exited sessions survive', async () => {
    // S-5: the client store must also drop evicted sessions (removed frames)
    const { createSessionStore } = await import('../web/src/sessionStore.js')
    const store = createSessionStore(base)
    const ids: string[] = []
    for (let i = 0; i < 25; i++) ids.push(await spawnBash())
    await Promise.all(ids.map(id => new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
      ws.on('open', () => ws.send(JSON.stringify({ type: 'input', data: 'exit\r' })))
      ws.on('close', () => resolve())
      ws.on('error', reject)
    })))
    // poll until all exits have landed
    for (let i = 0; i < 100; i++) {
      const list = await (await fetch(`${base}/api/sessions`)).json()
      const mine = list.filter((s: { id: string }) => ids.includes(s.id))
      if (mine.every((s: { status: string }) => s.status === 'exited')) break
      await new Promise(r => setTimeout(r, 100))
    }
    const list = await (await fetch(`${base}/api/sessions`)).json()
    const exited = list.filter((s: { status: string }) => s.status === 'exited')
    expect(exited.length).toBeLessThanOrEqual(20)
    // the survivors are the most recent, and the oldest are gone
    expect(list.some((s: { id: string }) => s.id === ids[0])).toBe(false)
    expect(list.some((s: { id: string }) => s.id === ids.at(-1))).toBe(true)
    // the live store mirrored the eviction — no ghost tree entries
    for (let i = 0; i < 100 && store.sessions().some(s => s.id === ids[0]); i++)
      await new Promise(r => setTimeout(r, 50))
    expect(store.sessions().some(s => s.id === ids[0])).toBe(false)
    expect(store.sessions().some(s => s.id === ids.at(-1))).toBe(true)
    store.dispose()
  }, 30000)
})

describe('S-8/S-9: status lifecycle over the live event stream', () => {
  it('hook flips a matching session to waiting; input flips it back to running', async () => {
    const sub = subscribe()
    await sub.ready

    const id = await spawnBash()
    const res = await hook({ cwd: cfg.home, hook_event_name: 'Notification' })
    expect(res.status).toBe(200)
    expect(await statusOf(id)).toBe('waiting')
    await sub.waitForEvent(e => e.id === id && e.status === 'waiting')

    // S-9: user input returns the session to running
    const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
    await new Promise<void>((r, j) => { ws.on('open', () => r()); ws.on('error', j) })
    ws.send(JSON.stringify({ type: 'input', data: 'echo hi\r' }))
    await sub.waitForEvent(e => e.id === id && e.status === 'running')
    expect(await statusOf(id)).toBe('running')
    ws.close()
    sub.close()
  }, 15000)

  it('exit reaches the event stream too', async () => {
    const sub = subscribe()
    await sub.ready
    const id = await spawnBash()
    const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
    await new Promise<void>((r, j) => { ws.on('open', () => r()); ws.on('error', j) })
    ws.send(JSON.stringify({ type: 'input', data: 'exit\r' }))
    await sub.waitForEvent(e => e.id === id && e.status === 'exited', 10000)
    ws.close()
    sub.close()
  }, 15000)
})
