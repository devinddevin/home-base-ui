// S-60/S-62: the design-system audit. shell.css must draw every font size,
// radius, and spacing value from the declared scales, and `outline` is
// reserved for the single shared :focus-visible treatment. This test IS the
// enforcement — the scales only stay real if literals outside them fail CI.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, 'shell.css'), 'utf8')

// strip comments; split into "selector { body }" blocks
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
const blocks = [...stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ selector: m[1]!.trim(), body: m[2]! }))

const decls = (prop: string): Array<{ selector: string; value: string }> =>
  blocks.flatMap(b =>
    [...b.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))]
      .map(m => ({ selector: b.selector, value: m[1]!.trim() })),
  )

describe('S-60: token scales', () => {
  it('S-60: every font-size reads a --fs-* token', () => {
    for (const d of decls('font-size')) {
      expect(d.value, `${d.selector} { font-size: ${d.value} }`).toMatch(/^var\(--fs-[0-4]\)$/)
    }
  })

  it('S-60: the five --fs steps are declared once, on :root', () => {
    const root = blocks.find(b => b.selector === ':root')
    expect(root).toBeDefined()
    for (const [tok, px] of [['--fs-0', '10px'], ['--fs-1', '11px'], ['--fs-2', '12px'], ['--fs-3', '13px'], ['--fs-4', '18px']]) {
      expect(root!.body, tok).toContain(`${tok}: ${px}`)
    }
  })

  it('S-60: every border-radius reads the radius scale (or 50% for circles)', () => {
    const allowed = new Set(['var(--radius)', 'var(--r-sm)', 'var(--r-xs)', 'var(--r-pill)', '50%'])
    for (const d of decls('border-radius')) {
      expect(allowed.has(d.value), `${d.selector} { border-radius: ${d.value} }`).toBe(true)
    }
  })

  it('S-60: padding/margin/gap px values sit on the 4px grid (2px half-step)', () => {
    const GRID = new Set([0, 2, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48])
    for (const prop of ['padding', 'margin', 'gap']) {
      for (const d of decls(`(?:${prop}|${prop}-(?:top|right|bottom|left|inline|block))`)) {
        for (const m of d.value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
          const n = Math.abs(Number(m[1]))
          expect(GRID.has(n), `${d.selector} { ${d.value} } — ${n}px off-grid`).toBe(true)
        }
      }
    }
  })
})

describe('S-62: one focus treatment', () => {
  it('S-62: a shared :focus-visible rule paints the outline', () => {
    const rule = blocks.find(b => b.selector === ':focus-visible')
    expect(rule, 'shared :focus-visible rule').toBeDefined()
    expect(rule!.body).toMatch(/outline:\s*2px solid/)
  })

  it('S-62: no other rule sets an outline (selection states use border/box-shadow)', () => {
    for (const d of decls('outline')) {
      expect(d.selector, `${d.selector} { outline: ${d.value} }`).toMatch(/^:focus-visible$|^:focus:not\(:focus-visible\)$/)
    }
  })
})
