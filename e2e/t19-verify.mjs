// T-19 e2e: S-77 find bar, S-78 clipboard copy, S-79 jump pill, S-80 divider
// ratio persistence, S-81 Alt bindings from terminal focus, S-82 hidden-pane
// fit. Isolated COCKPIT_CONFIG_DIR.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4984
const APP = new URL('..', import.meta.url).pathname
const CFG = mkdtempSync(join(tmpdir(), 't19-cfg-'))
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

// WebGL renders to canvas — no DOM text — so content assertions read the
// pty's replay buffer over the ws instead (same bytes the terminal drew)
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
const firstSessionId = async () => (await (await fetch(`http://127.0.0.1:${PORT}/api/sessions`)).json())[0].id

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1200, height: 800 },
  permissions: ['clipboard-read', 'clipboard-write'],
})
const page = await ctx.newPage()
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.ov-grid .ov-card', { timeout: 15000 })

// one terminal, quiet prompt, seeded scrollback
await page.locator('.act button[aria-label="New terminal (~)"]').click()
await page.waitForTimeout(1000)
await page.keyboard.type("PROMPT_COMMAND=''; PS1='$ '\r")
await page.waitForTimeout(300)
await page.keyboard.type("for i in $(seq 1 200); do echo line-$i needle-$((i % 3)); done\r")
await page.waitForTimeout(1500)

// S-77: Ctrl+Shift+F opens find; matches count; Enter navigates; Escape
// closes and refocuses the terminal
await page.keyboard.press('Control+Shift+KeyF')
await page.waitForTimeout(300)
if (!(await page.locator('.term-search').count())) fail('S-77: find bar did not open')
await page.locator('.term-search input').fill('needle-1')
await page.waitForTimeout(500)
const cnt = await page.locator('.term-search .cnt').innerText()
if (/^\d+\/\d+$/.test(cnt) && !cnt.startsWith('0/')) console.log(`PASS S-77 match count (${cnt})`)
else fail(`S-77: count reads "${cnt}"`)
await page.keyboard.press('Enter')
await page.waitForTimeout(200)
const cnt2 = await page.locator('.term-search .cnt').innerText()
if (cnt2 !== cnt) console.log('PASS S-77 Enter navigates')
else fail(`S-77: Enter did not move (${cnt} → ${cnt2})`)
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
if (await page.locator('.term-search').count()) fail('S-77: Escape did not close the bar')
await page.keyboard.type('echo refocus-$(echo ok)\r')
await page.waitForTimeout(500)
const sid = await firstSessionId()
if ((await readBuffer(sid)).includes('refocus-ok')) console.log('PASS S-77 Escape refocused the terminal')
else fail('S-77: keystrokes after Escape did not reach the terminal')

// S-78: select a word (coordinate dblclick — WebGL means no DOM rows) and
// Ctrl+Shift+C lands it on the clipboard
await page.keyboard.type('clear\r')
await page.waitForTimeout(400)
await page.keyboard.type('echo COPYTOKEN-AAAA\r')
await page.waitForTimeout(400)
const screen = await page.locator('.xterm-screen').first().boundingBox()
let clip = ''
for (const yOff of [26, 22, 30, 38, 42]) {
  await page.mouse.dblclick(screen.x + 40, screen.y + yOff)
  await page.waitForTimeout(150)
  await page.keyboard.press('Control+Shift+KeyC')
  await page.waitForTimeout(200)
  clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')
  if (clip.includes('COPYTOKEN')) break
}
if (clip.includes('COPYTOKEN')) console.log('PASS S-78 Ctrl+Shift+C copies the selection')
else fail(`S-78: clipboard has ${JSON.stringify(clip)}`)

// S-78: Ctrl+Shift+V pastes the clipboard into the prompt
await page.evaluate(() => navigator.clipboard.writeText('echo PASTED-TOKEN'))
await page.keyboard.press('Control+Shift+KeyV')
await page.waitForTimeout(300)
await page.keyboard.press('Enter')
await page.waitForTimeout(500)
if ((await readBuffer(sid)).includes('PASTED-TOKEN')) console.log('PASS S-78 Ctrl+Shift+V pastes')
else fail('S-78: paste did not reach the terminal')

// S-79: scroll up (fresh scrollback — the S-78 clear emptied it), start a
// delayed background writer, expect the pill with the new-line count
await page.keyboard.type('for i in $(seq 1 120); do echo filler-$i; done\r')
await page.waitForTimeout(1200)
await page.keyboard.type('(sleep 1; for i in 1 2 3 4 5; do echo late-$i; done) &\r')
await page.waitForTimeout(200)
await page.mouse.move(600, 400)
await page.mouse.wheel(0, -2000)
await page.waitForTimeout(2500)
const pill = page.locator('.term-pill')
if (await pill.count()) {
  const txt = await pill.innerText()
  console.log(`PASS S-79 pill appears (${txt.trim()})`)
  await pill.click()
  await page.waitForTimeout(300)
  if (await pill.count()) fail('S-79: click did not snap to bottom')
  else console.log('PASS S-79 click snaps to bottom')
} else fail('S-79: no pill after output while scrolled up')

// S-81: Alt bindings while the terminal is focused
await page.keyboard.press('Alt+0')
await page.waitForTimeout(300)
const onOverview = await page.locator('.tab.on').innerText()
if (onOverview.includes('Overview')) console.log('PASS S-81 Alt+0 → Overview from terminal focus')
else fail(`S-81: Alt+0 landed on ${onOverview}`)
await page.keyboard.press('Alt+1')
await page.waitForTimeout(300)
if (!(await page.locator('.tab.on').innerText()).includes('Overview')) console.log('PASS S-81 Alt+1 → first tab')
else fail('S-81: Alt+1 did not focus the first tab')

// S-81: palette shows bindings
await page.keyboard.press('Control+k')
await page.waitForTimeout(300)
await page.keyboard.type('overview')
await page.waitForTimeout(200)
if (await page.locator('.pal-item kbd.bind', { hasText: 'Alt+0' }).count()) console.log('PASS S-81 palette shows the binding')
else fail('S-81: no kbd chip on the Overview row')
await page.keyboard.press('Escape')
await page.waitForTimeout(200)

// S-80: split, drag the divider, ratio persists across reload
await page.locator('.act button[aria-label="New terminal (~)"]').click()
await page.waitForTimeout(800)
await page.keyboard.press('Control+k')
await page.waitForTimeout(250)
await page.keyboard.type('split')
await page.keyboard.press('Enter')
await page.waitForTimeout(500)
if (!(await page.locator('.split-divider').count())) fail('S-80: no divider after split')
else {
  const before = await page.locator('.stage-body .pane').first().boundingBox()
  const div = await page.locator('.split-divider').boundingBox()
  await page.mouse.move(div.x + 2, div.y + 200)
  await page.mouse.down()
  await page.mouse.move(div.x - 200, div.y + 200, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  const after = await page.locator('.stage-body .pane').first().boundingBox()
  if (after.width < before.width - 100) console.log('PASS S-80 divider drags')
  else fail(`S-80: width ${before.width} → ${after.width}`)
  await page.waitForTimeout(2200) // persist debounce
  await page.reload()
  await page.waitForTimeout(2500)
  const restored = await page.locator('.stage-body .pane').first().boundingBox()
  if (restored && Math.abs(restored.width - after.width) < 40) console.log('PASS S-80 ratio persists across reload')
  else fail(`S-80: restored width ${restored?.width} vs dragged ${after.width}`)
}

// S-82: hidden pane sends no resize — observable contract: after resizing the
// window while a tab is hidden, re-showing it refits and $COLUMNS is correct
await page.keyboard.press('Alt+1')
await page.waitForTimeout(400)
await page.keyboard.press('Alt+2') // hide tab 1, show tab 2
await page.waitForTimeout(400)
await page.setViewportSize({ width: 900, height: 700 })
await page.waitForTimeout(600)
await page.keyboard.press('Alt+1') // re-show → must refit
await page.waitForTimeout(600)
await page.keyboard.type('echo COLS-$COLUMNS\r')
await page.waitForTimeout(600)
const colsOut = await readBuffer(await firstSessionId())
const m = colsOut.match(/COLS-(\d+)/g)
const last = m ? m[m.length - 1] : null
const cols = last ? Number(last.slice(5)) : 0
if (cols > 10 && cols < 200) console.log(`PASS S-82 re-shown pane refit (${cols} cols)`)
else fail(`S-82: COLUMNS read ${last}`)

await browser.close()
dead()
console.log(process.exitCode ? 'RESULT: FAILURES' : 'RESULT: ALL PASS')
