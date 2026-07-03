// @vitest-environment jsdom
// S-14: selecting a theme restyles every surface from its tokens — the vars
// land on :root, terminals get concrete colors, and presets validate against
// the same rules as on-disk custom themes (S-15 shape compatibility).
import { describe, expect, it } from 'vitest'
import { validateTheme } from '../../server/themes.js'
import {
  alpha, applyTheme, currentTheme, deriveVars, DAYLIGHT, EMBER, MIDNIGHT,
  mix, onThemeChange, PRESETS, resolveInitialTheme, resolveThemeId, themeIdOf, xtermTheme,
} from './theme.js'

describe('S-14: presets', () => {
  it('S-14: exactly midnight (default), daylight, ember — all valid theme files', () => {
    expect(PRESETS.map(p => p.name)).toEqual(['Midnight', 'Daylight', 'Ember'])
    for (const p of PRESETS) expect(validateTheme(p), p.name).toBeNull()
  })

  it('S-14: preset var overrides only pin keys the derivation defines', () => {
    for (const p of PRESETS) {
      const derived = deriveVars(p)
      for (const k of Object.keys(p.vars ?? {})) {
        expect(derived[k], `${p.name} pins unknown var ${k}`).toBeDefined()
      }
    }
  })
})

describe('S-14: applyTheme restyles the shell', () => {
  it('S-14: sets every derived var on :root and notifies terminal subscribers', () => {
    let notified = ''
    const off = onThemeChange(t => { notified = t.name })
    applyTheme(EMBER)
    const root = document.documentElement.style
    expect(root.getPropertyValue('--bg0')).toBe(EMBER.ui.bg0)
    expect(root.getPropertyValue('--accent')).toBe(EMBER.ui.accent)
    expect(root.getPropertyValue('--warn-tint-bg')).toBe(mix(EMBER.ui.bg0, EMBER.ui.warning, 0.07))
    expect(root.getPropertyValue('--font-mono')).toBe(EMBER.ui.fontMono)
    expect(notified).toBe('Ember')
    expect(currentTheme().name).toBe('Ember')
    off()
    applyTheme(MIDNIGHT)
    expect(notified).toBe('Ember') // unsubscribed — no further calls
    // midnight pins its hand-tuned values over the derivation
    expect(root.getPropertyValue('--bg-chrome')).toBe('#11141a')
  })

  it('S-14/S-15: a custom theme (14 ui keys, no pinned vars) derives a full palette', () => {
    const custom = { ...DAYLIGHT, name: 'My Custom', vars: undefined }
    const keys = Object.keys(deriveVars(custom))
    applyTheme(custom)
    const root = document.documentElement.style
    for (const k of keys) expect(root.getPropertyValue(k), k).not.toBe('')
    applyTheme(MIDNIGHT)
  })
})

describe('S-14: theme identity survives name collisions (judge finding)', () => {
  it('S-14: a custom theme named like a preset resolves to itself, not the preset', () => {
    const impostor = { ...EMBER, name: 'Midnight' }
    expect(resolveThemeId(themeIdOf(impostor, true), [impostor])).toBe(impostor)
    expect(resolveThemeId('Midnight', [impostor])).toBe(MIDNIGHT)
    expect(resolveThemeId('custom:Gone', [])).toBeNull()
    expect(resolveThemeId('Nope', [impostor])).toBeNull()
  })
})

describe('S-14/S-15: boot resolution + old-cockpit migration', () => {
  const custom = { ...EMBER, name: 'Sapphire' }
  it('S-14: a prefs id wins over any old-cockpit selection', () => {
    expect(resolveInitialTheme('Daylight', [custom], 'Sapphire').theme).toBe(DAYLIGHT)
  })
  it('S-15: no prefs choice → the old cockpit selection migrates when visible', () => {
    expect(resolveInitialTheme(undefined, [custom], 'Sapphire'))
      .toEqual({ theme: custom, id: 'custom:Sapphire' })
  })
  it('S-14: unknown ids and unmigratable selections fall back to midnight', () => {
    expect(resolveInitialTheme('custom:Gone', [custom], null).theme).toBe(MIDNIGHT)
    expect(resolveInitialTheme(undefined, [], 'Glass Cockpit').theme).toBe(MIDNIGHT)
    expect(resolveInitialTheme(undefined, [custom], null).theme).toBe(MIDNIGHT)
  })
})

describe('S-14: terminal theming', () => {
  it('S-14: the 16-slot ansi palette maps onto xterm colors', () => {
    const t = xtermTheme(MIDNIGHT)
    expect(t.background).toBe(MIDNIGHT.terminal.background)
    expect(t.red).toBe(MIDNIGHT.terminal.ansi[1])
    expect(t.brightWhite).toBe(MIDNIGHT.terminal.ansi[15])
  })

  it('S-14: xterm selection reads the theme accent at 30% (T-17 chrome polish)', () => {
    for (const p of PRESETS) {
      expect(xtermTheme(p).selectionBackground).toBe(alpha(p.ui.accent, 0.3))
    }
  })

  it('S-14: the pane padding paints the terminal background — no off-shade ring', () => {
    applyTheme(EMBER)
    expect(document.documentElement.style.getPropertyValue('--term-bg'))
      .toBe(EMBER.terminal.background)
    applyTheme(MIDNIGHT)
    expect(document.documentElement.style.getPropertyValue('--term-bg'))
      .toBe(MIDNIGHT.terminal.background)
  })
})

describe('color math', () => {
  it('mix interpolates linearly; alpha emits rgba', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mix('#102030', '#102030', 0.7)).toBe('#102030')
    expect(alpha('#4f8cff', 0.53)).toBe('rgba(79, 140, 255, 0.53)')
  })
})

describe('S-61: elevation tiers derive for any theme', () => {
  const tiers = (vars: Record<string, string>) => [
    ['chrome', vars['--surface-0'], 'none'],
    ['card', vars['--surface-2'], vars['--shadow-1']],
    ['overlay', vars['--surface-3'], vars['--shadow-2']],
  ] as const

  it('S-61: presets and a synthetic custom theme emit three distinct tiers', () => {
    const synthetic = { ...EMBER, name: 'Synthetic', ui: { ...EMBER.ui, bg0: '#101418', bg1: '#161b22' }, vars: undefined }
    for (const t of [...PRESETS, synthetic]) {
      const vars = deriveVars(t)
      for (const [label, surface, shadow] of tiers(vars)) {
        expect(surface, `${t.name} ${label} surface`).toBeTruthy()
        expect(shadow, `${t.name} ${label} shadow`).toBeTruthy()
      }
      const pairs = tiers(vars).map(([, s, sh]) => `${s}|${sh}`)
      expect(new Set(pairs).size, `${t.name} tiers must be pairwise distinct`).toBe(3)
      expect(vars['--surface-0'], `${t.name} chrome sits below the stage`).not.toBe(t.ui.bg0)
    }
  })

  it('S-61: light themes keep flat surfaces and let shadows carry depth', () => {
    const vars = deriveVars(DAYLIGHT)
    expect(vars['--surface-2']).toBe(DAYLIGHT.ui.bg1)
    expect(vars['--shadow-1']).not.toBe(deriveVars(MIDNIGHT)['--shadow-1'])
  })
})
