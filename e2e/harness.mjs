// Shared e2e preamble — the plumbing every tNN-verify.mjs used to copy:
// boot the server on an isolated COCKPIT_CONFIG_DIR (never the real prefs),
// launch Chromium, wait for the Overview, and hand back the helpers. Story
// scripts own their port, fixtures, and assertions.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

export async function boot({ port, prefix, env = {}, context = null, viewport = { width: 1200, height: 800 } }) {
  const app = new URL('..', import.meta.url).pathname
  const cfg = mkdtempSync(join(tmpdir(), `${prefix}-cfg-`))
  const server = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: app, detached: true,
    env: { ...process.env, COCKPIT_PORT: String(port), COCKPIT_CONFIG_DIR: cfg, ...env },
    stdio: 'ignore',
  })
  const dead = () => { try { process.kill(-server.pid) } catch { /* gone */ } }
  process.on('exit', dead)
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break } catch { /* boot */ }
    await new Promise(r => setTimeout(r, 200))
  }

  const fail = (m) => { console.error('FAIL ' + m); process.exitCode = 1 }
  const api = (path, init) => fetch(`http://127.0.0.1:${port}/api${path}`, init)

  // WebGL renders to canvas — no DOM text — so content assertions read the
  // pty's replay buffer over the ws instead (same bytes the terminal drew)
  const readBuffer = (id) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/pty?id=${id}&since=0`)
    let out = ''
    let settle
    ws.on('message', (data, isBinary) => {
      if (!isBinary && data.toString().startsWith('{')) return
      out += data.toString()
      clearTimeout(settle)
      settle = setTimeout(() => { ws.close(); resolve(out) }, 300)
    })
    ws.on('open', () => { settle = setTimeout(() => { ws.close(); resolve(out) }, 800) })
    ws.on('error', () => resolve(out))
  })

  const browser = await chromium.launch()
  const page = context
    ? await (await browser.newContext({ viewport, ...context })).newPage()
    : await browser.newPage({ viewport })
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('.ov-grid .ov-card', { timeout: 15000 })

  const finish = async () => {
    await browser.close()
    dead()
    console.log(process.exitCode ? 'RESULT: FAILURES' : 'RESULT: ALL PASS')
  }

  return { page, browser, fail, api, readBuffer, finish, dead, port }
}
