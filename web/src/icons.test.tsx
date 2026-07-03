// @vitest-environment jsdom
// S-69: chrome glyphs come from the bundled inline-SVG icon set with
// accessible names — no font-character icons remain anywhere in the shell.
// Two enforcement layers: a source audit (the old glyph characters may not
// reappear in any component) and a render audit (labelled icons expose their
// name; icon-only buttons carry an aria-label).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.js'
import { Icon, PATHS } from './icons.js'
import { stubBootFetch, stubStripApis } from './testing/bootStubs.js'
import { installDialogPolyfill } from './testing/jsdomDialog.js'

installDialogPolyfill()

// ---- source audit ----

// every font-glyph icon T-17 retired; none may creep back into a component.
// ✓ ✗ … — · ↑ stay: those are typographic marks inside text runs, not
// pictographic chrome (the S-69 line drawn at review).
const FORBIDDEN = ['⌂', '¶', '✳', '▮', '◐', '🖥', '❮', '✕', '×', '✦', '⬒', '▶', '●']

// recursive, and .css counts too — a `content: '✕'` would otherwise evade the
// sweep (review finding)
const SRC = __dirname
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(d =>
    d.isDirectory() ? walk(join(dir, d.name))
      : /\.(tsx|ts|css)$/.test(d.name) && !/\.test\.(tsx|ts)$/.test(d.name) ? [join(dir, d.name)]
      : [])
const sources = walk(SRC).map(f => relative(SRC, f))

const stripComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?<!:)\/\/.*$/gm, '')

describe('S-69: no font-character icons in the shell sources', () => {
  it('S-69: none of the retired glyphs appear outside comments', () => {
    for (const file of sources) {
      const code = stripComments(readFileSync(join(SRC, file), 'utf8'))
      for (const glyph of FORBIDDEN) {
        expect(code.includes(glyph), `${file} contains "${glyph}"`).toBe(false)
      }
    }
  })

  it('S-69: every bundled icon is consumed by product code (no dead icons)', () => {
    const product = sources
      .filter(f => f !== 'icons.tsx' && !f.startsWith('testing/'))
      .map(f => readFileSync(join(SRC, f), 'utf8'))
      .join('\n')
    for (const name of Object.keys(PATHS)) {
      expect(product.includes(`name="${name}"`), `icon "${name}" has no consumer`).toBe(true)
    }
  })
})

// ---- render audit ----

describe('S-69: the Icon component exposes accessible names', () => {
  afterEach(cleanup)

  it('S-69: an Icon with a label is an img named by it', () => {
    render(<Icon name="x" label="Close tab" />)
    const svg = screen.getByLabelText('Close tab')
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect(svg.getAttribute('role')).toBe('img')
  })

  it('S-69: an unlabelled Icon is decorative — hidden from the tree', () => {
    const { container } = render(<Icon name="home" />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
  })

  it('S-69: every icon renders a single path from the bundled set', () => {
    for (const name of Object.keys(PATHS) as Array<keyof typeof PATHS>) {
      const { container, unmount } = render(<Icon name={name} />)
      const svg = container.querySelector('svg')!
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
      expect(svg.getAttribute('stroke')).toBe('currentColor')
      expect(svg.querySelectorAll('path')).toHaveLength(1)
      unmount()
    }
  })
})

// ---- chrome audit: icon-only buttons in the real shell ----

// a saved layout with one dead session → a placeholder tab, so the strip
// (and its close button) exists without spawning xterm in jsdom
const PREFS = {
  layout: { tabs: [{ kind: 'session', spawnKind: 'bash', cwd: '/p/one' }], right: [], active: 0 },
}

describe('S-69: every icon-only button in the chrome has an aria-label', () => {
  let restoreStripApis: () => void
  beforeEach(() => {
    restoreStripApis = stubStripApis()
    stubBootFetch(PREFS)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    restoreStripApis()
  })

  it('S-69: activity bar, tab close — all named; their icons decorative', async () => {
    const { container } = render(<App />)
    await screen.findByText('Terminal · one') // restore ran; the strip has a tab
    const buttons = [...container.querySelectorAll('button')]
    const iconOnly = buttons.filter(b => b.textContent!.trim() === '')
    expect(iconOnly.length).toBeGreaterThanOrEqual(5) // 4 activity buttons + tab ✕
    for (const b of iconOnly) {
      expect(b.getAttribute('aria-label'), b.outerHTML).toBeTruthy()
      for (const svg of b.querySelectorAll('svg')) {
        expect(svg.getAttribute('aria-hidden'), b.outerHTML).toBe('true')
      }
    }
    // S-69's named close affordance: the ✕ names its tab
    fireEvent.click(screen.getByLabelText('Close Terminal · one'))
    expect(screen.queryByText('Terminal · one')).toBeNull()
  })
})
