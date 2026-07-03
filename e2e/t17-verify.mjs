// T-17 e2e: S-66 overflow, S-67 middle-click + reorder persistence,
// S-68 close-focus-neighbor, S-69 svg icons. Isolated COCKPIT_CONFIG_DIR.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4980
const APP = new URL('..', import.meta.url).pathname
const CFG = mkdtempSync(join(tmpdir(), 't17-cfg-'))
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
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } })
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.ov-grid .ov-card', { timeout: 15000 })

const newTerminal = async () => {
  await page.keyboard.press('Control+k')
  await page.waitForTimeout(250)
  await page.keyboard.type('new terminal (~')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(700)
}
// open 2 project homes + 7 terminals → 10 tabs (story: "e2e with 10 tabs")
for (const name of ['home-base', 'home-base-ui']) {
  await page.locator(`.side [data-project="${name}"] .r1`).first().click()
  await page.waitForTimeout(400)
}
for (let i = 0; i < 7; i++) await newTerminal()
const tabCount = await page.locator('.tabs .tab').count()
if (tabCount < 10) fail(`expected ≥10 tabs, got ${tabCount}`)

// S-69: no font glyphs in tabs; svg icons present; activity bar labeled
const stripText = await page.locator('.tabs').innerText()
for (const g of ['⌂', '¶', '✕']) if (stripText.includes(g)) fail(`S-69: glyph ${g} in tab strip`)
if (!(await page.locator('.tabs .tab svg').count())) fail('S-69: no svg icons in tabs')
const unlabeled = await page.locator('.act button:not([aria-label]):not([title])').count()
if (unlabeled) fail(`S-69: ${unlabeled} unlabeled activity buttons`)

// S-66: shrink → overflow class + active in view
await page.setViewportSize({ width: 700, height: 800 })
await page.waitForTimeout(400)
const over = await page.locator('.tabs').evaluate(el => ({
  scrollable: el.scrollWidth > el.clientWidth, cls: el.classList.contains('overflowing'),
}))
if (!over.scrollable) console.log('note: strip not scrollable at 700px — widen tab set')
else if (!over.cls) fail('S-66: overflowing class missing while scrollable')
// focus last tab via click after scrolling to it, then assert it is in view
await page.locator('.tabs').evaluate(el => { el.scrollLeft = el.scrollWidth })
await page.locator('.tabs .tab').last().click()
await page.waitForTimeout(300)
const inView = await page.locator('.tab.on').evaluate(el => {
  const t = el.getBoundingClientRect(), s = el.parentElement.getBoundingClientRect()
  return t.left >= s.left - 1 && t.right <= s.right + 1
})
if (!inView) fail('S-66: active tab not scrolled into view')
else console.log('PASS S-66 overflow + active-in-view')

// S-66: scroll-position-aware fades — fully right: left edge fades, right
// edge does NOT dim the last (active) tab; fully left: mirror image
const fades = await page.locator('.tabs').evaluate(async el => {
  // scroll events land on the next frame — wait two rAFs after each move
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  el.scrollLeft = el.scrollWidth
  await frame()
  const atRight = { l: el.classList.contains('fade-l'), r: el.classList.contains('fade-r') }
  el.scrollLeft = 0
  await frame()
  const atLeft = { l: el.classList.contains('fade-l'), r: el.classList.contains('fade-r') }
  return { atRight, atLeft }
})
await page.waitForTimeout(200)
if (fades.atRight.l && !fades.atRight.r && !fades.atLeft.l && fades.atLeft.r)
  console.log('PASS S-66 scroll-position-aware edge fades')
else fail(`S-66 fades wrong: ${JSON.stringify(fades)}`)

// S-68: focus a middle terminal tab, close it, expect LEFT neighbor focused
await page.setViewportSize({ width: 1100, height: 800 })
const titles = async () => page.locator('.tabs .tab').allInnerTexts()
let t = await titles()
const midIdx = t.length - 2 // a terminal tab with neighbors both sides
await page.locator('.tabs .tab').nth(midIdx).click()
await page.waitForTimeout(200)
const leftTitle = t[midIdx - 1]
await page.locator('.tabs .tab').nth(midIdx).locator('.x').click()
await page.waitForTimeout(300)
const onTitle = (await page.locator('.tab.on').innerText()).trim()
if (onTitle === leftTitle.trim()) console.log('PASS S-68 close focuses left neighbor')
else fail(`S-68: expected "${leftTitle.trim()}" focused, got "${onTitle}"`)

// S-67: middle-click closes
const before = (await titles()).length
await page.locator('.tabs .tab').last().click({ button: 'middle' })
await page.waitForTimeout(300)
if ((await titles()).length === before - 1) console.log('PASS S-67 middle-click close')
else fail('S-67: middle-click did not close tab')

// S-67: drag reorder + persistence
t = await titles()
const src = page.locator('.tabs .tab').nth(t.length - 1)
const dst = page.locator('.tabs .tab').nth(1)
await src.dragTo(dst)
await page.waitForTimeout(600)
const after = await titles()
if (after.join('|') === t.join('|')) fail('S-67: drag reorder changed nothing')
await page.waitForTimeout(2200) // persist debounce + flush
await page.reload()
await page.waitForTimeout(2500)
// closed-but-alive sessions resurface as extra tabs on reload (S-6 detach
// semantics) — the persisted ORDER is the prefix
const restored = await titles()
if (restored.slice(0, after.length).join('|') === after.join('|')) {
  console.log('PASS S-67 reorder persists across reload (live detached sessions resurfaced after, per S-6)')
} else fail(`S-67 persist: before reload [${after}] after [${restored}]`)

await browser.close()
dead()
console.log(process.exitCode ? 'RESULT: FAILURES' : 'RESULT: ALL PASS')
