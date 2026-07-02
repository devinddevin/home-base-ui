import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type http from 'node:http'
import { AddressInfo } from 'node:net'
import WebSocket from 'ws'
import { loadConfig } from './config.js'
import { startServer } from './index.js'

const cfg = loadConfig({})

let base: string
let wsBase: string
let server: http.Server

beforeAll(async () => {
  server = await startServer(0)
  const { port } = server.address() as AddressInfo
  base = `http://127.0.0.1:${port}`
  wsBase = `ws://127.0.0.1:${port}`
})
afterAll(() => server.close())

async function spawnBash(): Promise<string> {
  const res = await fetch(`${base}/api/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'bash', cwd: cfg.home }),
  })
  return (await res.json()).id
}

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
  const ready = fetch(`${base}/api/events`, { signal: ctrl.signal }).then(res => {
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
