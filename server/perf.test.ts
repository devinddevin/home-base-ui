// S-50/S-51 (T-14): performance gates on the real server. S-51 is measured
// exactly as specified — keystroke echo round-trips over the real WS/pty
// path with 10 concurrent sessions. S-50's full definition (browser paints
// an interactive Overview < 1 s) needs chromium, which CI doesn't run; the
// authoritative browser numbers live in the T-14 PR (scratchpad bench:
// ~850 ms warm incl. render). This file guards the server half of that
// budget — a warm index.html + the four boot API calls — so a server-side
// regression can't silently eat the 1 s.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type http from 'node:http'
import WebSocket from 'ws'
import { bootServer, spawnBash } from './test-helpers.js'

let base: string
let wsBase: string
let server: http.Server

beforeAll(async () => {
  ({ server, base, wsBase } = await bootServer())
})
afterAll(() => server.close())

const attach = (id: string): Promise<WebSocket> => new Promise((resolve, reject) => {
  const ws = new WebSocket(`${wsBase}/pty?id=${id}`)
  ws.on('open', () => resolve(ws))
  ws.on('error', reject)
})

/** one keystroke → first pty output byte, in ms */
const echoOnce = (ws: WebSocket): Promise<number> => new Promise(resolve => {
  const t0 = process.hrtime.bigint()
  // ws delivers even text frames as Buffers — isBinary is the real
  // control-vs-pty discriminator (review finding: a typeof check is dead)
  const onMsg = (_data: unknown, isBinary: boolean) => {
    if (!isBinary) return // control frame, not echo
    ws.off('message', onMsg)
    resolve(Number(process.hrtime.bigint() - t0) / 1e6)
  }
  ws.on('message', onMsg)
  ws.send(JSON.stringify({ type: 'input', data: 'x' }))
})

describe('S-51: keystroke echo under concurrent load', () => {
  it('S-51: p95 echo < 50 ms with 10 concurrent live sessions', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => spawnBash(base)))
    const sockets = await Promise.all(ids.map(attach))
    try {
      await new Promise(r => setTimeout(r, 1500)) // shells settle their prompts

      const lat: number[] = []
      for (let round = 0; round < 10; round++) {
        lat.push(...await Promise.all(sockets.map(echoOnce))) // all typing at once
        await new Promise(r => setTimeout(r, 30))
      }
      lat.sort((a, b) => a - b)
      const p95 = lat[Math.floor(lat.length * 0.95)]!
      // eslint-disable-next-line no-console
      console.log(`S-51 echo: n=${lat.length} p50=${lat[Math.floor(lat.length / 2)]!.toFixed(1)} ms p95=${p95.toFixed(1)} ms`)
      expect(p95).toBeLessThan(50)
    } finally {
      // detach ≠ kill (S-6): end the shells too, or 10 bashes outlive the
      // test — and a failed assertion must still clean up (judge finding)
      for (const ws of sockets) {
        try { ws.send(JSON.stringify({ type: 'input', data: 'exit\r' })) } catch { /* already closed */ }
        ws.close()
      }
    }
  }, 30000)
})

describe('S-50: warm-load server budget', () => {
  // the boot-critical calls: index.html + the fast git-only project scan the
  // Overview paints from (?issues=0 — gh network calls fill chips later)
  const BOOT = ['/', '/api/projects?issues=0', '/api/sessions', '/api/prefs', '/api/themes']

  it('S-50: warm index.html + the boot API calls answer well inside the 1 s budget', async () => {
    await Promise.all(BOOT.map(p => fetch(base + p))) // warm caches, then measure
    const t0 = Date.now()
    const responses = await Promise.all(BOOT.map(p => fetch(base + p)))
    const ms = Date.now() - t0
    for (const r of responses) expect(r.status).toBe(200)
    // eslint-disable-next-line no-console
    console.log(`S-50 server half: boot fetches in ${ms} ms (browser total budget 1000 ms)`)
    expect(ms).toBeLessThan(500) // leaves ≥500 ms for the client to render
  }, 30000)

  it('S-50: the fast scan really skips gh — openIssues null, still a full listing', async () => {
    const fast = await (await fetch(`${base}/api/projects?issues=0`)).json() as
      Array<{ name: string; openIssues: number | null }>
    expect(fast.length).toBeGreaterThan(0)
    for (const p of fast) expect(p.openIssues).toBeNull()
  })
})
