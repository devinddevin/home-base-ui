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
  const { id } = await res.json()
  return id
}

/** Attach and collect pty bytes until `until` matches the accumulated text. */
function attach(id: string, since?: number) {
  const url = `${wsBase}/pty?id=${id}${since !== undefined ? `&since=${since}` : ''}`
  const ws = new WebSocket(url)
  let bytes = 0
  let text = ''
  const controls: { type?: string; [k: string]: unknown }[] = []
  ws.on('message', (data: Buffer, isBinary: boolean) => {
    // control frames are always text; pty bytes are always binary
    if (!isBinary) {
      controls.push(JSON.parse(data.toString()))
      return
    }
    bytes += data.length
    text += data.toString('utf8')
  })
  const opened = new Promise<void>((res, rej) => { ws.on('open', () => res()); ws.on('error', rej) })
  const waitFor = (pattern: string | RegExp, ms = 15000) =>
    new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error(`timeout waiting for ${pattern}\n--- got ---\n${text.slice(-2000)}`)), ms)
      const check = () => {
        if (typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text)) {
          clearTimeout(t); res()
        }
      }
      ws.on('message', check)
      check()
    })
  return {
    ws, opened, waitFor,
    send: (o: object) => ws.send(JSON.stringify(o)),
    getBytes: () => bytes,
    getText: () => text,
    controls,
  }
}

/** Count how many of L1..Ln appear in `text` as whole output lines, and how often. */
function lineCounts(text: string, n: number): Map<number, number> {
  const counts = new Map<number, number>()
  for (const m of text.matchAll(/(?:^|\n|\r)L(\d+)(?=\r|\n|$)/g)) {
    const k = Number(m[1])
    if (k >= 1 && k <= n) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return counts
}

describe('S-22: reattach replays missed output — no gap, no duplicate', () => {
  it('detach mid-stream, reattach with since=<received bytes>, stream is exact', async () => {
    const id = await spawnBash()
    const a = attach(id)
    await a.opened
    await a.waitFor(/\$|#|>/) // any prompt
    a.send({ type: 'input', data: 'seq -f L%.0f 1 2000; echo DONE_$(echo T3)\r' })
    await a.waitFor(/(^|\n|\r)L500(\r|\n)/)
    // Snapshot text+bytes atomically: the reattach contract is "replay from
    // the last byte the client PROCESSED", so frames delivered to `a` after
    // this instant are the dead client's lost frames — excluded on purpose.
    const aText = a.getText()
    const since = a.getBytes()
    a.ws.close() // detach mid-stream; pty keeps producing

    const b = attach(id, since)
    await b.opened
    await b.waitFor('DONE_T3')
    b.ws.close()

    const combined = aText + b.getText()
    const counts = lineCounts(combined, 2000)
    const missing = [...Array(2000).keys()].map(i => i + 1).filter(k => !counts.has(k))
    const dupes = [...counts].filter(([, c]) => c > 1).map(([k]) => k)
    expect(missing).toEqual([])
    expect(dupes).toEqual([])
  }, 30000)

  it('detach does not kill the session anymore', async () => {
    const id = await spawnBash()
    const a = attach(id)
    await a.opened
    a.ws.close()
    await new Promise(r => setTimeout(r, 500))
    const list = await (await fetch(`${base}/api/sessions`)).json()
    const s = list.find((x: { id: string }) => x.id === id)
    expect(s?.status).toBe('running')
  }, 15000)
})

describe('S-6: fresh attach replays buffered scrollback', () => {
  it('replays at least 5000 lines produced while nobody was attached', async () => {
    const id = await spawnBash()
    const a = attach(id)
    await a.opened
    await a.waitFor(/\$|#|>/)
    a.send({ type: 'input', data: 'seq -f L%.0f 1 6000; echo DONE_$(echo T3)\r' })
    await a.waitFor('DONE_T3')
    a.ws.close()

    const b = attach(id, 0)
    await b.opened
    await b.waitFor('DONE_T3')
    b.ws.close()
    const counts = lineCounts(b.getText(), 6000)
    expect(counts.size).toBeGreaterThanOrEqual(5000)
  }, 30000)

  it('attach to an exited session still replays scrollback and reports exit', async () => {
    const id = await spawnBash()
    const a = attach(id)
    await a.opened
    await a.waitFor(/\$|#|>/)
    a.send({ type: 'input', data: 'echo SCROLL_$(echo BACK_MARKER); exit 7\r' })
    await new Promise<void>(r => a.ws.on('close', () => r()))

    const b = attach(id, 0)
    await b.opened
    await b.waitFor('SCROLL_BACK_MARKER')
    const sawExit = await new Promise<number | null>(res => {
      const t = setTimeout(() => res(null), 5000)
      const check = () => {
        const e = b.controls.find(c => c.type === 'exit')
        if (e) { clearTimeout(t); res(e.code as number) }
      }
      b.ws.on('message', check)
      b.ws.on('close', check)
      check()
    })
    expect(sawExit).toBe(7)
  }, 20000)
})
