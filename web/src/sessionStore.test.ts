// S-5: a session's status change reaches the session tree without a page
// reload. The store is the seam: it consumes /api/sessions/events (SSE over
// fetch streaming — same code path in browser and node) and upserts
// SessionInfo; the tree renders glyphs straight from it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { WebSocket } from 'ws'
import { bootServer, cfg, spawnBash, type TestServer } from '../../server/test-helpers.js'
import { createSessionStore, type SessionStore } from './sessionStore.js'

let server: Server
let base: string
let wsBase: string
let store: SessionStore | undefined

beforeEach(async () => {
  ;({ server, base, wsBase } = await bootServer() as TestServer)
})

afterEach(async () => {
  store?.dispose()
  store = undefined
  await new Promise(r => server.close(r))
})

const until = async <T>(fn: () => T | undefined, what: string): Promise<T> => {
  const deadline = Date.now() + 5000
  for (;;) {
    const v = fn()
    if (v !== undefined) return v
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, 25))
  }
}

const statusOf = (id: string) => store!.sessions().find(x => x.id === id)?.status

describe('sessionStore (S-5)', () => {
  it('receives the connect snapshot', async () => {
    const id = await spawnBash(base)
    store = createSessionStore(base)
    await until(() => (statusOf(id) === 'running' ? true : undefined), 'snapshot with running session')
  })

  it('S-5: hook-driven waiting flip arrives with no re-fetch', async () => {
    const id = await spawnBash(base)
    store = createSessionStore(base)
    await until(() => statusOf(id), 'snapshot')

    const res = await fetch(`${base}/api/hooks/claude`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hook_event_name: 'Notification', cwd: cfg.home }),
    })
    expect(res.status).toBe(200)
    await until(() => (statusOf(id) === 'waiting' ? true : undefined), 'waiting over SSE')
  })

  it('S-5: in-terminal exit flips the stored status to exited', async () => {
    const id = await spawnBash(base)
    store = createSessionStore(base)
    await until(() => statusOf(id), 'snapshot')

    const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
    await new Promise(r => ws.once('open', r))
    ws.send(JSON.stringify({ type: 'input', data: 'exit\r' }))
    await until(() => (statusOf(id) === 'exited' ? true : undefined), 'exited over SSE')
    ws.close()
  })

  it('a session spawned after connect appears without re-fetch', async () => {
    store = createSessionStore(base)
    // wait for the connect snapshot (it notifies) so the later arrival must be a push
    let notified = false
    store.subscribe(() => { notified = true })
    await until(() => (notified ? true : undefined), 'snapshot to notify')
    const id = await spawnBash(base) // spawned after the snapshot → only a push can deliver it
    await until(() => (statusOf(id) === 'running' ? true : undefined), 'creation event over SSE')
  })

  it('a removed frame drops the session from the store', async () => {
    const a = { id: 'a', kind: 'bash', cwd: '/x', status: 'exited' }
    const b = { id: 'b', kind: 'bash', cwd: '/x', status: 'running' }
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(
          `event: snapshot\ndata: ${JSON.stringify([a, b])}\n\n` +
          `event: removed\ndata: ${JSON.stringify({ id: 'a' })}\n\n`,
        ))
      },
    })
    const realFetch = globalThis.fetch
    globalThis.fetch = (() => Promise.resolve(new Response(body, { status: 200 }))) as typeof fetch
    try {
      store = createSessionStore('http://stubbed')
      await until(
        () => (store!.sessions().length === 1 ? true : undefined),
        'removed frame to prune the snapshot',
      )
      expect(store.sessions()[0]!.id).toBe('b')
    } finally {
      globalThis.fetch = realFetch
    }
  })

  it('unsubscribed listeners stay silent', async () => {
    store = createSessionStore(base)
    let calls = 0
    const unsub = store.subscribe(() => { calls += 1 })
    const id = await spawnBash(base)
    await until(() => statusOf(id), 'first spawn to arrive')
    expect(calls).toBeGreaterThan(0)
    unsub()
    const at = calls
    await spawnBash(base)
    await new Promise(r => setTimeout(r, 300))
    expect(calls).toBe(at)
  })
})
