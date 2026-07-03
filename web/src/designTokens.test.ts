// S-60/S-62/S-65: the design-system audit. shell.css must draw every font
// size, radius, and spacing value from the declared scales, every
// transition/animation from the motion tokens (disabled under
// prefers-reduced-motion), and `outline` is reserved for the single shared
// :focus-visible treatment. This test IS the enforcement — the scales only
// stay real if literals outside them fail CI.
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

  it('S-60: the five --fs steps are declared once, on :root — and nowhere else', () => {
    const root = blocks.find(b => b.selector === ':root')
    expect(root).toBeDefined()
    for (const [tok, px] of [['--fs-0', '10px'], ['--fs-1', '11px'], ['--fs-2', '12px'], ['--fs-3', '13px'], ['--fs-4', '18px']]) {
      expect(root!.body, tok).toContain(`${tok}: ${px}`)
    }
    for (const b of blocks) {
      if (b.selector === ':root') continue
      expect(b.body, `${b.selector} redeclares an --fs token`).not.toMatch(/--fs-\d\s*:/)
    }
  })

  it('S-60: no shorthand/longhand escape hatches (font:, corner radii, rem/em spacing)', () => {
    // `font: inherit` (form-control reset) carries the parent's token — fine;
    // any other font: shorthand smuggles a size past the --fs audit.
    expect(decls('font').filter(d => d.value !== 'inherit'), 'font: shorthand hides a size from the audit').toEqual([])
    expect(decls('border-(?:top|bottom)-(?:left|right)-radius'), 'corner radius longhands').toEqual([])
    for (const prop of ['padding', 'margin', 'gap']) {
      for (const d of decls(`(?:${prop}|${prop}-[a-z-]+)`)) {
        expect(d.value, `${d.selector} { ${d.value} } — non-px unit in spacing`).not.toMatch(/\d(?:rem|em|vh|vw|vmin|vmax|%)/)
      }
    }
  })

  it('S-60: every border-radius reads the radius scale', () => {
    const allowed = new Set(['var(--radius)', 'var(--r-sm)', 'var(--r-xs)', 'var(--r-pill)'])
    for (const d of decls('border-radius')) {
      expect(allowed.has(d.value), `${d.selector} { border-radius: ${d.value} }`).toBe(true)
    }
  })

  it('S-60: padding/margin/gap px values sit on the strict 4px grid', () => {
    const GRID = new Set([0, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48])
    for (const prop of ['padding', 'margin', 'gap']) {
      for (const d of decls(`(?:${prop}|${prop}-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)`)) {
        for (const m of d.value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
          const n = Math.abs(Number(m[1]))
          expect(GRID.has(n), `${d.selector} { ${d.value} } — ${n}px off-grid`).toBe(true)
        }
      }
    }
  })
})

describe('S-65: motion tokens + reduced motion', () => {
  it('S-65: --dur-1/--dur-2/--ease-out are declared once, on :root — and nowhere else', () => {
    const root = blocks.find(b => b.selector === ':root')
    expect(root).toBeDefined()
    for (const [tok, val] of [
      ['--dur-1', '100ms'],
      ['--dur-2', '160ms'],
      ['--ease-out', 'cubic-bezier(0.2, 0, 0, 1)'],
    ] as const) {
      expect(root!.body.match(new RegExp(`${tok}\\s*:`, 'g')) ?? [], `${tok} declared exactly once`).toHaveLength(1)
      expect(root!.body, tok).toContain(`${tok}: ${val}`)
    }
    for (const b of blocks) {
      if (b.selector === ':root') continue
      expect(b.body, `${b.selector} redeclares a motion token`).not.toMatch(/--(?:dur-\d|ease-[a-z-]+)\s*:/)
    }
  })

  it('S-65: every transition reads the tokens — no raw durations/easings, never `all`', () => {
    const ds = decls('transition')
    expect(ds.length, 'hover/selection surfaces transition').toBeGreaterThan(0)
    for (const d of ds) {
      const ctx = `${d.selector} { transition: ${d.value} }`
      expect(d.value, `${ctx} — transition: all`).not.toMatch(/(?:^|[\s,])all\b/)
      expect(d.value, `${ctx} — raw duration literal`).not.toMatch(/(?:^|[\s,(])\.?\d+(?:\.\d+)?m?s\b/)
      // token usage (--ease-out) is fine; a bare easing keyword/function is not
      expect(d.value, `${ctx} — raw easing literal`).not.toMatch(/cubic-bezier\(|(?<!-)\b(?:ease|linear|steps)\b/)
      for (const seg of d.value.split(',').map(s => s.trim())) {
        expect(seg, ctx).toMatch(/^[a-z-]+ var\(--dur-[12]\) var\(--ease-out\)$/)
      }
    }
  })

  it('S-65: every animation reads the tokens; longhands live only in the reduced-motion kill switch', () => {
    const ds = decls('animation')
    expect(ds.length, 'overlay entrance animates').toBeGreaterThan(0)
    for (const d of ds) {
      for (const seg of d.value.split(',').map(s => s.trim())) {
        // dot-pulse is the ONE sanctioned loop (S-74 attention pulse) — the
        // pulse tier is pinned to its keyframes so no other animation can
        // borrow `infinite` (review finding)
        expect(seg, `${d.selector} { animation: ${d.value} }`)
          .toMatch(/^(?:[a-z][a-z0-9-]* var\(--dur-[12]\) var\(--ease-out\)|dot-pulse var\(--dur-pulse\) var\(--ease-out\) infinite alternate)$/)
      }
    }
    // longhands may exist ONLY inside the reduce media block — excise it and
    // demand the remainder is clean (a top-level `*` rule with the same
    // selector must NOT satisfy this — review finding on the flat parser)
    const RM_BLOCK = /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\}\s*\}/
    const outside = stripped.replace(RM_BLOCK, '')
    expect(outside, 'motion longhand outside the reduced-motion kill switch')
      .not.toMatch(/(?:transition|animation)-(?:duration|delay|timing-function)\s*:/)
  })

  it('S-65: a prefers-reduced-motion reduce block zeroes every duration', () => {
    const rm = stripped.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\}\s*\}/)?.[1]
    expect(rm, 'reduced-motion media query').toBeDefined()
    expect(rm!).toContain('*, *::before, *::after')
    expect(rm!).toMatch(/transition-duration:\s*0\.01ms !important/)
    expect(rm!).toMatch(/animation-duration:\s*0\.01ms !important/)
    // and loops must actually STOP — duration alone leaves `infinite` cycling
    expect(rm!).toMatch(/animation-iteration-count:\s*1 !important/)
  })
})

describe('S-62: one focus treatment', () => {
  it('S-62: a shared :focus-visible rule paints the outline', () => {
    const rule = blocks.find(b => b.selector === ':focus-visible')
    expect(rule, 'shared :focus-visible rule').toBeDefined()
    expect(rule!.body).toMatch(/outline:\s*2px solid/)
  })

  it('S-62: no other rule sets an outline (selection states use border/box-shadow)', () => {
    for (const d of decls('outline(?:-(?:style|width|color|offset))?')) {
      expect(d.selector, `${d.selector} { outline: ${d.value} }`).toMatch(/^:focus-visible$|^:focus:not\(:focus-visible\)$/)
    }
  })
})
