// T-20 e2e: S-84 exit footer (Enter closes, R reruns), S-85 Alt+T reopen as
// confirm-to-respawn placeholder, S-88 help overlay, S-90 homepage dashboard
// (one CTA, labeled sections, npm collapsed), S-86/S-87 task runs stay home
// with a single-fire pending row, S-83 failure toast with View-log action.
// Fully hermetic: isolated COCKPIT_CONFIG_DIR + a temp projects root with a
// fake "demo" project (nothing real is scanned or run). S-89 skeletons and
// the spawn-failure Retry toast are unit-covered (skeleton.test.tsx,
// toasts.test.ts) — a local server is too fast to catch the grace window.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4987
const APP = new URL('..', import.meta.url).pathname
const CFG = mkdtempSync(join(tmpdir(), 't20-cfg-'))
const PROJ = mkdtempSync(join(tmpdir(), 't20-proj-'))
const HB = mkdtempSync(join(tmpdir(), 't20-hb-'))
mkdirSync(join(PROJ, 'demo'))
writeFileSync(join(PROJ, 'demo', 'guardrails.json'), JSON.stringify({
  commands: { spin: 'sleep 30', fail: 'sleep 1; exit 3' },
}))
writeFileSync(join(PROJ, 'demo', 'package.json'), JSON.stringify({
  name: 'demo', scripts: { noop: 'true', hello: 'echo hi' },
}))

const server = spawn('npx', ['tsx', 'server/index.ts'], {
  cwd: APP, detached: true,
  env: {
    ...process.env, COCKPIT_PORT: String(PORT), COCKPIT_CONFIG_DIR: CFG,
    COCKPIT_PROJECTS_DIR: PROJ, COCKPIT_HOME_BASE: HB,
  },
  stdio: 'ignore',
})
const dead = () => { try { process.kill(-server.pid) } catch { /* gone */ } }
process.on('exit', dead)
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break } catch { /* boot */ }
  await new Promise(r => setTimeout(r, 200))
}

const fail = (m) => { console.error('FAIL ' + m); process.exitCode = 1 }
const api = async (p) => (await fetch(`http://127.0.0.1:${PORT}/api${p}`)).json()

// WebGL renders to canvas — content assertions read the pty replay buffer
import WebSocket from 'ws'
const readBuffer = (id) => new Promise((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/pty?id=${id}&since=0`)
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
const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage()
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.ov-grid .ov-card', { timeout: 15000 })

// S-88: Ctrl+/ opens the shortcut help; Escape closes it
await page.keyboard.press('Control+Slash')
await page.waitForTimeout(300)
if (await page.locator('dialog.modal-host[open] .help-grid').count()) console.log('PASS S-88 Ctrl+/ opens help')
else fail('S-88: no help overlay on Ctrl+/')
if (await page.locator('.help-grid', { hasText: 'Alt+0' }).count()) console.log('PASS S-88 shortcuts listed')
else fail('S-88: bindings missing from help')
if (await page.locator('.help-row .help-dot').count()) console.log('PASS S-88 status legend rendered')
else fail('S-88: no status legend')
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
if (await page.locator('dialog.modal-host[open]').count()) fail('S-88: Escape did not close help')

// S-84: a clean exit shows the footer with code and both affordances
await page.locator('.act button[aria-label="New terminal (~)"]').click()
await page.waitForTimeout(1000)
await page.keyboard.type('exit\r')
await page.waitForTimeout(800)
const footer = page.locator('.term-footer')
if (await footer.count()) {
  const txt = await footer.innerText()
  if (/exited 0/.test(txt) && /Enter/.test(txt) && /R/.test(txt)) console.log(`PASS S-84 exit footer (${txt.trim().replace(/\s+/g, ' ')})`)
  else fail(`S-84: footer reads "${txt}"`)
} else fail('S-84: no footer after exit')

// S-84: R reruns into the same tab — footer clears, keystrokes reach a live pty
await page.keyboard.press('r')
await page.waitForTimeout(1200)
if (await page.locator('.term-footer').count()) fail('S-84: footer still up after R')
await page.locator('.xterm-screen').first().click()
await page.keyboard.type('echo RERUN-OK\r')
await page.waitForTimeout(600)
const liveBash = (await api('/sessions')).find(s => s.kind === 'bash' && s.status !== 'exited')
if (liveBash && (await readBuffer(liveBash.id)).includes('RERUN-OK')) console.log('PASS S-84 R reruns in place')
else fail('S-84: rerun terminal not live')

// S-84: Enter on the footer closes the tab
await page.keyboard.type('exit\r')
await page.waitForTimeout(800)
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
const tabsAfterClose = await page.locator('.tab').count()
if (tabsAfterClose === 1) console.log('PASS S-84 Enter closes the exited tab')
else fail(`S-84: ${tabsAfterClose} tabs after Enter (want 1)`)

// S-85: Alt+T reopens the closed tab as a confirm-to-respawn placeholder —
// never an auto-run — and its button brings the terminal back
await page.keyboard.press('Alt+t')
await page.waitForTimeout(400)
if (await page.locator('.dead-card').count()) console.log('PASS S-85 Alt+T reopens as placeholder')
else fail('S-85: no placeholder after Alt+T')
const sessionsBeforeRespawn = (await api('/sessions')).filter(s => s.status !== 'exited').length
if (sessionsBeforeRespawn === 0) console.log('PASS S-85 reopen did not auto-run')
else fail(`S-85: ${sessionsBeforeRespawn} live sessions before confirming respawn`)
await page.locator('.dead-card button', { hasText: 'Respawn' }).click()
await page.waitForTimeout(1200)
if (await page.locator('.xterm-screen').count()) console.log('PASS S-85 respawn confirms into a live terminal')
else fail('S-85: no terminal after respawn')
await page.keyboard.press('Alt+w') // drop the terminal tab; homepage tests next
await page.waitForTimeout(300)

// S-90: the demo homepage — untracked pipeline states, the ONE CTA below acts
await page.locator('.ov-card .nm.link', { hasText: 'demo' }).click()
await page.waitForSelector('.ph-wrap[data-phase]', { timeout: 10000 })
await page.waitForSelector('.ph-tasks', { timeout: 10000 })
const scaffoldButtons = await page.locator('button', { hasText: /Scaffold/ }).count()
if (scaffoldButtons === 1) console.log('PASS S-90 exactly one scaffold CTA')
else fail(`S-90: ${scaffoldButtons} scaffold buttons`)
if (await page.locator('.ph-untracked button').count()) fail('S-90: pipeline block still has a button')
if (await page.locator('.ph-tasks .k', { hasText: 'Guardrails checks' }).count()) console.log('PASS S-90 guardrails section labeled')
else fail('S-90: no Guardrails checks label')
const npmOpen = await page.locator('details.ph-npm').evaluate(d => d.open)
// textContent, not innerText — .k uppercases via CSS text-transform
const npmSummary = await page.locator('details.ph-npm summary').evaluate(el => el.textContent)
if (!npmOpen && npmSummary === 'npm scripts (2)') console.log('PASS S-90 npm scripts collapsed behind count')
else fail(`S-90: npm details open=${npmOpen} summary="${npmSummary}"`)

// S-86/S-87: running a task keeps focus on the homepage; the row goes pending
// and its button disarms; no new tab opens
const tabsBeforeRun = await page.locator('.tab').count()
await page.locator('button[aria-label="Run guardrails · spin"]').click()
await page.waitForTimeout(600)
if (await page.locator('[data-task-id="guardrails:spin"] .exit.pending').count()) console.log('PASS S-86 row goes pending, focus stays home')
else fail('S-86: no pending state on the row')
if (await page.locator('button[aria-label="Run guardrails · spin"]').isDisabled()) console.log('PASS S-87 run button disarmed while pending')
else fail('S-87: run button still armed')
if (await page.locator('.tab').count() === tabsBeforeRun) console.log('PASS S-86 no tab opened by the run')
else fail('S-86: running opened a tab')

// S-83/S-86: a failing run toasts with a View-log action that opens the log
await page.locator('button[aria-label="Run guardrails · fail"]').click()
await page.waitForTimeout(4000) // sleep 1 + exit, then the 2s task poll
const toast = page.locator('.toast', { hasText: 'failed' })
if (await toast.count()) console.log(`PASS S-83 failure toast (${(await toast.first().innerText()).replace(/\s+/g, ' ').trim()})`)
else fail('S-83: no toast after failing task')
const viewLog = page.locator('.toast button', { hasText: 'View log' })
if (await viewLog.count()) {
  await viewLog.click()
  await page.waitForTimeout(400)
  if (await page.locator('.tab').count() === tabsBeforeRun + 1) console.log('PASS S-86 View log opens the task session')
  else fail('S-86: View log did not open a tab')
} else fail('S-86: no View-log action on the toast')

// cleanup: kill the 30s spinner so the server exits cleanly
const spinner = (await api('/sessions')).find(s => s.kind === 'task' && s.status !== 'exited')
if (spinner) await fetch(`http://127.0.0.1:${PORT}/api/sessions/${spinner.id}`, { method: 'DELETE' })

await browser.close()
dead()
console.log(process.exitCode ? 'RESULT: FAILURES' : 'RESULT: ALL PASS')
