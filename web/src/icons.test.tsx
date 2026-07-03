// @vitest-environment jsdom
// S-69: chrome glyphs come from the bundled inline-SVG icon set with
// accessible names — no font-character icons remain anywhere in the shell.
// Two enforcement layers: a source audit (the old glyph characters may not
// reappear in any component) and a render audit (labelled icons expose their
// name; icon-only buttons carry an aria-label).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.js'
import { Icon, PATHS } from './icons.js'
import { installDialogPolyfill } from './testing/jsdomDialog.js'

installDialogPolyfill()

// ---- source audit ----

// every font-glyph icon T-17 retired; none may creep back into a component
const FORBIDDEN = ['⌂', '¶', '✳', '▮', '◐', '🖥', '❮', '✕', '×', '✦', '⬒']

const SRC = __dirname
const sources = readdirSync(SRC)
  .filter(f => /\.(tsx|ts)$/.test(f) && !/\.test\.(tsx|ts)$/.test(f))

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

const json = (data: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) } as Response)

// a saved layout with one dead session → a placeholder tab, so the strip
// (and its close button) exists without spawning xterm in jsdom
const PREFS = {
  layout: { tabs: [{ kind: 'session', spawnKind: 'bash', cwd: '/p/one' }], right: [], active: 0 },
}

describe('S-69: every icon-only button in the chrome has an aria-label', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/sessions/events')) return new Promise<Response>(() => {})
      if (url.includes('/api/sessions')) return json([])
      if (url.includes('/api/projects')) return json([])
      if (url.includes('/api/gh')) return json({ connected: false })
      if (url.includes('/api/themes')) return json({ custom: [], oldActive: null })
      if (url.includes('/api/prefs')) return json(PREFS)
      throw new Error(`icons.test fetch stub: unmodeled URL ${url}`)
    }))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('S-69: activity bar, tab close — all named; their icons decorative', async () => {
    const { container } = render(<App />)
    await screen.findByText('bash · one') // restore ran; the strip has a tab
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
    fireEvent.click(screen.getByLabelText('Close bash · one'))
    expect(screen.queryByText('bash · one')).toBeNull()
  })
})
