// T-18 e2e: S-70 kill via context menu, S-71 menu + detach tooltip,
// S-72 product labels + rename, S-73 OSC title, S-74 activity dot,
// S-75 title badge + statusbar jump. Isolated COCKPIT_CONFIG_DIR.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4981
const APP = new URL('..', import.meta.url).pathname
const CFG = mkdtempSync(join(tmpdir(), 't18-cfg-'))
const server = spawn('npx', ['tsx', 'server/index.ts'], {
  cwd: APP, detached: true,
  env: { ...process.env, COCKPIT_PORT: String(PORT), COCKPIT_CONFIG_DIR: CFG },
  stdio: 'ignore',
})
const dead = () => { try { process.kill(-server.pid) } catch { /* gone */ } }
process.on('exit', dead)
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break } catch { /* boot */ }
  await new Promise(r => setTimeout(r, 200))
}

const fail = (m) => { console.error('FAIL ' + m); process.exitCode = 1 }
const api = (path, init) => fetch(`http://127.0.0.1:${PORT}/api${path}`, init)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.ov-grid .ov-card', { timeout: 15000 })

// spawn two terminals via the activity bar
for (let i = 0; i < 2; i++) {
  await page.locator('.act button[aria-label="New terminal (~)"]').click()
  await page.waitForTimeout(800)
}

// S-72: no raw spawn kinds anywhere; the tree's detail row carries the
// product name even after PS1's own OSC title takes over the label (S-73)
const strip = await page.locator('.tabs').innerText()
const tree = await page.locator('.side').innerText()
if (/bash/.test(strip + tree)) fail(`S-72: raw spawn kind visible: ${strip} | ${tree}`)
else if (!/Terminal ·/.test(tree)) fail(`S-72: no product label in the tree: ${tree}`)
else console.log('PASS S-72 product labels, no raw kinds')

// S-71: live tab ✕ is labeled detach
const xTitle = await page.locator('.tab.on .x').getAttribute('title')
if (xTitle === 'Detach (session keeps running)') console.log('PASS S-71 detach tooltip')
else fail(`S-71: ✕ title is ${JSON.stringify(xTitle)}`)

// S-73: an OSC 0 title becomes the tab label (silence PS1's own title first)
await page.keyboard.type("PROMPT_COMMAND=''; PS1='$ '\r")
await page.waitForTimeout(400)
await page.keyboard.type("printf '\\033]0;OSC-LABEL\\007'\r")
await page.waitForTimeout(1000)
const onTabText = await page.locator('.tab.on').innerText()
if (onTabText.includes('OSC-LABEL')) console.log('PASS S-73 OSC title becomes the label')
else fail(`S-73: tab still says ${JSON.stringify(onTabText)}`)

// S-71/S-72: rename via context menu wins over the OSC title
await page.locator('.tab.on').click({ button: 'right' })
await page.waitForTimeout(300)
await page.locator('.ctx button', { hasText: 'Rename' }).click()
await page.locator('.ctx input').fill('my renamed session')
await page.keyboard.press('Enter')
await page.waitForTimeout(800)
const renamed = await page.locator('.tab.on').innerText()
if (renamed.includes('my renamed session')) console.log('PASS S-72 rename wins')
else fail(`S-72: rename did not land: ${JSON.stringify(renamed)}`)

// S-74: run output in the OTHER (non-visible) terminal → activity dot on its
// tree row; viewing it clears the dot
const sessions = await (await api('/sessions')).json()
const activeId = await page.locator('.tab.on').getAttribute('data-session-id')
const other = sessions.find(s => s.id !== activeId)
if (!other) fail('S-74: expected a second session')
else {
  // type into the hidden session over its own ws? simplest: focus it, start a
  // slow ticker, switch away, wait for a tick
  await page.locator(`.tabs .tab[data-session-id="${other.id}"]`).click()
  await page.keyboard.type("while true; do echo tick; sleep 1; done\r")
  await page.waitForTimeout(300)
  await page.locator(`.tabs .tab[data-session-id="${activeId}"]`).click() // hide it
  await page.waitForTimeout(2000)
  const dot = await page.locator(`.side [data-session-id="${other.id}"] .act-dot`).count()
  if (dot > 0) console.log('PASS S-74 activity dot on hidden session')
  else fail('S-74: no activity dot after hidden output')
  await page.locator(`.tabs .tab[data-session-id="${other.id}"]`).click()
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(1200)
  const dotAfter = await page.locator(`.side [data-session-id="${other.id}"] .act-dot`).count()
  if (dotAfter === 0) console.log('PASS S-74 viewing clears the dot')
  else fail('S-74: dot survives viewing')
}

// S-75: flip a session to waiting via the Claude hook → title carries count,
// statusbar control jumps to it
const hookCwd = (await (await api('/sessions')).json())[0].cwd
await api('/hooks/claude', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ hook_event_name: 'Notification', cwd: hookCwd }),
})
await page.waitForTimeout(1000)
const title = await page.title()
if (/\(\d+ waiting\)/.test(title)) console.log('PASS S-75 title carries the waiting count')
else fail(`S-75: document.title is ${JSON.stringify(title)}`)
await page.locator('.statusbar button.needs-you').click()
await page.waitForTimeout(500)
const focussed = await page.locator('.tab.on').getAttribute('data-session-id')
const waitingIds = (await (await api('/sessions')).json()).filter(s => s.status === 'waiting').map(s => s.id)
if (waitingIds.includes(focussed)) console.log('PASS S-75 statusbar jump focuses a waiting session')
else fail(`S-75: statusbar jump landed on ${focussed}, waiting: ${waitingIds}`)

// S-75: Alt+J reaches the same cycle from the keyboard
await page.locator('.tabs .tab', { hasText: 'Overview' }).first().click()
await page.waitForTimeout(200)
await page.keyboard.press('Alt+j')
await page.waitForTimeout(400)
const altFocus = await page.locator('.tab.on').getAttribute('data-session-id')
if (waitingIds.includes(altFocus)) console.log('PASS S-75 Alt+J jumps to a waiting session')
else fail(`S-75: Alt+J landed on ${altFocus}`)

// S-70: kill via the context menu — registry entry gone within 2 s, tab too
// (re-read: Alt+J may have cycled focus to a different waiting session)
const victim = await page.locator('.tab.on').getAttribute('data-session-id')
await page.locator('.tab.on').click({ button: 'right' })
await page.waitForTimeout(300)
await page.locator('.ctx button', { hasText: 'Kill session' }).click()
await page.waitForTimeout(2000)
const after = await (await api('/sessions')).json()
if (after.some(s => s.id === victim)) fail('S-70: killed session still listed')
else console.log('PASS S-70 kill removes from the registry within 2s')
const tabGone = await page.locator(`.tabs .tab[data-session-id="${victim}"]`).count()
if (tabGone === 0) console.log('PASS S-70 the tab went with it')
else fail('S-70: tab lingers after kill')

// S-70: DELETE unknown → 404
if ((await api('/sessions/nope', { method: 'DELETE' })).status === 404) console.log('PASS S-70 unknown id → 404')
else fail('S-70: unknown id did not 404')

await browser.close()
dead()
console.log(process.exitCode ? 'RESULT: FAILURES' : 'RESULT: ALL PASS')
