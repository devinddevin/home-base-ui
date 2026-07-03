/** S-14/S-15: theming. Themes keep the OLD cockpit's on-disk shape — 14 ui
 * keys + a terminal palette — so custom themes saved by the old cockpit work
 * unchanged. The shell needs a richer palette than 14 colors (chrome, tints,
 * glows), so applyTheme derives the extended vars with color math; presets
 * additionally pin hand-tuned exact values via `vars`. Every CSS color in
 * shell.css reads one of these vars — that is what S-14 means by "every
 * surface restyles from its tokens". */
import type { Theme } from './api.js'

export type XtermTheme = {
  background: string; foreground: string; cursor: string; selectionBackground: string
  black: string; red: string; green: string; yellow: string
  blue: string; magenta: string; cyan: string; white: string
  brightBlack: string; brightRed: string; brightGreen: string; brightYellow: string
  brightBlue: string; brightMagenta: string; brightCyan: string; brightWhite: string
}

// ---- color math (hex in, hex/rgba out; presets can pin exact values) ----

const parse = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '')
  const s = h.length === 3 ? [...h].map(c => c + c).join('') : h
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
}
const toHex = (rgb: number[]): string =>
  `#${rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`

/** mix(a, b, t): t of the way from a to b, like CSS color-mix. */
export const mix = (a: string, b: string, t: number): string => {
  const [ar, ag, ab] = parse(a); const [br, bg, bb] = parse(b)
  return toHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t])
}
export const alpha = (hex: string, a: number): string => {
  const [r, g, b] = parse(hex)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}
const luminance = (hex: string): number => {
  const [r, g, b] = parse(hex)
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

// ---- derived vars: the extended palette every surface reads ----

export function deriveVars(theme: Theme): Record<string, string> {
  const ui = theme.ui
  const { bg0, bg1, bg2, border, text, textDim, accent, accentContrast, success, warning, danger } = ui
  const dark = '#000000'
  const isLight = luminance(bg0) > 0.5
  return {
    '--bg0': bg0,
    '--bg1': bg1,
    '--bg-item': bg2,
    '--bg-chrome': mix(bg0, dark, 0.22),
    '--bg-status': mix(bg0, dark, 0.28),
    '--border': border,
    '--border-card': mix(border, accent, 0.07),
    '--hover-border': mix(border, accent, 0.28),
    '--on-bg': mix(bg1, accent, 0.1),
    '--row-border': alpha(border, 0.4),
    '--text': text,
    '--bright': mix(text, '#ffffff', 0.55),
    '--dim': textDim,
    '--dimmer': mix(textDim, bg0, 0.25),
    '--idle': mix(border, accent, 0.18),
    '--accent': accent,
    '--accent-contrast': accentContrast,
    '--accent-text': mix(accent, text, 0.45),
    '--accent-dim-text': mix(accent, textDim, 0.55),
    '--accent-tint': alpha(accent, 0.13),
    '--accent-tint-strong': alpha(accent, 0.2),
    '--accent-glow': alpha(accent, 0.53),
    '--accent-soft-border': mix(border, accent, 0.42),
    '--accent-chip-bg': mix(bg0, accent, 0.12),
    '--accent-chip-border': mix(border, accent, 0.3),
    '--ok': success,
    '--ok-text': mix(success, textDim, 0.35),
    '--ok-tint-bg': mix(bg0, success, 0.08),
    '--ok-tint-border': mix(border, success, 0.25),
    '--ok-glow': alpha(success, 0.53),
    '--warn': warning,
    '--warn-contrast': mix(warning, '#000000', 0.85),
    '--warn-text': mix(warning, textDim, 0.45),
    '--warn-text-bright': mix(warning, text, 0.5),
    '--warn-tint-bg': mix(bg0, warning, 0.07),
    '--warn-tint-bg-deep': mix(bg0, warning, 0.04),
    '--warn-tint-border': mix(border, warning, 0.28),
    '--warn-glow': alpha(warning, 0.53),
    '--warn-glow-soft': alpha(warning, 0.13),
    '--bad': danger,
    '--bad-tint-bg': mix(bg0, danger, 0.08),
    '--bad-tint-border': mix(border, danger, 0.25),
    '--scrim': 'rgba(0, 0, 0, 0.55)',
    // S-61: elevation tiers — chrome (0) sits below the stage, cards (2)
    // above it, overlays (3) on top. Dark themes elevate by lightening;
    // light themes keep white surfaces and let the shadows carry depth.
    '--surface-0': mix(bg0, dark, isLight ? 0.06 : 0.12),
    '--surface-2': isLight ? bg1 : mix(bg1, '#ffffff', 0.025),
    '--surface-3': isLight ? bg1 : mix(bg1, '#ffffff', 0.06),
    '--shadow-1': `0 1px 2px ${alpha(dark, isLight ? 0.08 : 0.18)}`,
    '--shadow-2': `0 16px 48px ${alpha(dark, isLight ? 0.22 : 0.45)}, 0 0 0 1px ${mix(border, text, 0.08)}`,
    // owned by the terminal palette, not derived from ui: the pane padding
    // must paint exactly what xterm paints or every theme gets an off ring
    '--term-bg': theme.terminal.background,
    '--radius': ui.radius,
    '--font-ui': ui.fontUi,
    '--font-mono': ui.fontMono,
  }
}

// ---- presets (S-14): midnight is today's shell, values pinned exactly ----

export interface Preset extends Theme {
  /** exact var overrides — presets are hand-tuned, not derived */
  vars?: Record<string, string>
}

const FONT_UI = "system-ui, 'Segoe UI', sans-serif"
const FONT_MONO = "ui-monospace, 'Cascadia Code', Consolas, monospace"

export const MIDNIGHT: Preset = {
  name: 'Midnight',
  ui: {
    bg0: '#171a21', bg1: '#1a1f2b', bg2: '#181d29', border: '#232834',
    text: '#c3cad6', textDim: '#66738c', accent: '#4f8cff', accentContrast: '#0a1020',
    success: '#3ddc97', warning: '#ffd166', danger: '#e5484d',
    radius: '10px', fontUi: FONT_UI, fontMono: FONT_MONO,
  },
  // the exact hexes shell.css shipped with before tokenization (T-5..T-12)
  vars: {
    '--bg-chrome': '#11141a', '--surface-0': '#141822', '--bg-status': '#10131a',
    '--border-card': '#242c3e', '--hover-border': '#33405c', '--on-bg': '#232a3a',
    '--bright': '#e8eefc', '--dimmer': '#525d70', '--idle': '#39445c',
    '--accent-text': '#9cc0ff', '--accent-dim-text': '#6f88bb',
    '--accent-chip-bg': '#12203a', '--accent-chip-border': '#1f3a66',
    '--accent-soft-border': '#33518f',
    '--ok-text': '#57b585', '--ok-tint-bg': '#0f2419', '--ok-tint-border': '#1f4d38',
    '--warn-text': '#c9a86a', '--warn-text-bright': '#e8d9a8', '--warn-contrast': '#221a02',
    '--warn-tint-bg': '#2a2210', '--warn-tint-bg-deep': '#181307', '--warn-tint-border': '#4d3f14',
    '--bad-tint-bg': '#24100f', '--bad-tint-border': '#5c2020',
    '--row-border': '#20263466',
  },
  terminal: {
    background: '#12151c', foreground: '#c3cad6', cursor: '#4f8cff',
    ansi: ['#1d2230', '#e5484d', '#3ddc97', '#ffd166', '#4f8cff', '#b48cff', '#4dd0c4', '#c3cad6',
      '#39445c', '#f2777c', '#7ceab9', '#ffe09a', '#9cc0ff', '#d1bcff', '#8fe6de', '#e8eefc'],
  },
}

export const DAYLIGHT: Preset = {
  name: 'Daylight',
  ui: {
    bg0: '#f4f5f8', bg1: '#ffffff', bg2: '#eceef4', border: '#d8dce6',
    text: '#333a48', textDim: '#7a8496', accent: '#2f6fe0', accentContrast: '#ffffff',
    success: '#1c9e6a', warning: '#b07d18', danger: '#c93942',
    radius: '10px', fontUi: FONT_UI, fontMono: FONT_MONO,
  },
  vars: {
    '--bg-chrome': '#e6e8ef', '--surface-0': '#eceef4', '--bg-status': '#e6e8ef',
    '--bright': '#12161f', '--dimmer': '#98a1b2', '--scrim': 'rgba(20, 24, 34, 0.35)',
  },
  terminal: {
    background: '#fbfbfd', foreground: '#333a48', cursor: '#2f6fe0',
    ansi: ['#e2e5ec', '#c93942', '#1c9e6a', '#b07d18', '#2f6fe0', '#8250df', '#0f8a8a', '#57606f',
      '#b9c0cd', '#e05f67', '#2bbd85', '#d09a2e', '#5c8ff0', '#a475f0', '#28aaaa', '#12161f'],
  },
}

export const EMBER: Preset = {
  name: 'Ember',
  ui: {
    bg0: '#1c1512', bg1: '#241b16', bg2: '#211813', border: '#372a20',
    text: '#d8c9bc', textDim: '#8f7d6d', accent: '#e8853d', accentContrast: '#1c0f04',
    success: '#7fbf63', warning: '#e8c04d', danger: '#e05545',
    radius: '10px', fontUi: FONT_UI, fontMono: FONT_MONO,
  },
  terminal: {
    background: '#181110', foreground: '#d8c9bc', cursor: '#e8853d',
    ansi: ['#2c211a', '#e05545', '#7fbf63', '#e8c04d', '#6b9fd8', '#c087b8', '#5abfa8', '#d8c9bc',
      '#584639', '#ef8276', '#a4d68c', '#f2d685', '#95bce6', '#d5aacd', '#88d5c3', '#f2e8de'],
  },
}

export const PRESETS: Preset[] = [MIDNIGHT, DAYLIGHT, EMBER]
export const DEFAULT_THEME = MIDNIGHT.name

/** The persisted identifier. Custom themes are namespaced (`custom:<name>`)
 * so a custom theme named "Midnight" can't be shadowed by the preset on
 * restore (judge finding) — and vice versa. */
export const themeIdOf = (t: Theme, custom: boolean): string => (custom ? `custom:${t.name}` : t.name)

export function resolveThemeId(id: string, custom: Theme[]): Theme | null {
  return id.startsWith('custom:')
    ? custom.find(t => themeIdOf(t, true) === id) ?? null
    : PRESETS.find(t => t.name === id) ?? null
}

/** Boot resolution: prefs' namespaced id wins; with no choice in prefs yet,
 * migrate the OLD cockpit's persisted selection when it names a custom theme
 * we can still see (S-15's "unchanged" includes what the user was looking
 * at); otherwise midnight. Always yields a theme. */
export function resolveInitialTheme(
  prefsTheme: unknown, custom: Theme[], oldActive: string | null,
): { theme: Theme; id: string } {
  if (typeof prefsTheme === 'string') {
    const t = resolveThemeId(prefsTheme, custom)
    if (t) return { theme: t, id: prefsTheme } // unknown/deleted id falls through
  } else {
    const migrated = custom.find(t => t.name === oldActive)
    if (migrated) return { theme: migrated, id: themeIdOf(migrated, true) }
  }
  return { theme: MIDNIGHT, id: DEFAULT_THEME }
}

// ---- application + subscription (terminals re-theme live) ----

export const xtermTheme = (t: Theme): XtermTheme => {
  const a = t.terminal.ansi
  return {
    background: t.terminal.background, foreground: t.terminal.foreground, cursor: t.terminal.cursor,
    // T-17 chrome polish: selection reads the ui accent, not an ansi slot
    selectionBackground: alpha(t.ui.accent, 0.3),
    black: a[0]!, red: a[1]!, green: a[2]!, yellow: a[3]!,
    blue: a[4]!, magenta: a[5]!, cyan: a[6]!, white: a[7]!,
    brightBlack: a[8]!, brightRed: a[9]!, brightGreen: a[10]!, brightYellow: a[11]!,
    brightBlue: a[12]!, brightMagenta: a[13]!, brightCyan: a[14]!, brightWhite: a[15]!,
  }
}

let current: Theme = MIDNIGHT
const listeners = new Set<(t: Theme) => void>()

export const currentTheme = (): Theme => current

/** Terminals (and anything else holding non-CSS colors) re-theme through
 * this; returns an unsubscribe. */
export function onThemeChange(cb: (t: Theme) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** S-14: restyle every surface — sets all vars on :root and notifies
 * subscribers. Presets pin exact vars; customs (plain Themes — Preset with
 * no `vars`) derive theirs. */
export function applyTheme(theme: Preset): void {
  const vars = { ...deriveVars(theme), ...theme.vars }
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v)
  current = theme
  for (const cb of listeners) cb(theme)
}
