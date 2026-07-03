/** S-14/S-15: themes API. Custom themes are the OLD cockpit's files in
 * `${configDir}/themes/*.json`, served unchanged (S-15) — this router never
 * writes them (the spec has no theme editor; the old cockpit remains the
 * only writer of these files). Presets live in the web bundle (they're
 * design tokens, not data); the active choice persists in prefs. */
import { Router } from 'express'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import type { Theme } from './types.js'

const UI_KEYS = ['bg0', 'bg1', 'bg2', 'border', 'text', 'textDim', 'accent',
  'accentContrast', 'success', 'warning', 'danger', 'radius', 'fontUi', 'fontMono'] as const

/** Ported from the old cockpit verbatim in behavior — both apps must agree
 * on what a valid theme file is. Null = valid. */
export function validateTheme(t: unknown): string | null {
  const doc = t as { name?: unknown; ui?: Record<string, unknown>; terminal?: Record<string, unknown> } | null
  if (!doc || typeof doc.name !== 'string' || !doc.name.trim()) return 'missing name'
  for (const k of UI_KEYS) if (typeof doc.ui?.[k] !== 'string' || !doc.ui[k]) return `missing ui.${k}`
  const term = doc.terminal
  if (!term || [term.background, term.foreground, term.cursor].some(v => typeof v !== 'string'))
    return 'missing terminal background/foreground/cursor'
  if (!Array.isArray(term.ansi) || term.ansi.length !== 16 || term.ansi.some(c => typeof c !== 'string'))
    return 'terminal.ansi must be exactly 16 color strings'
  return null
}

export function createThemesRouter(cfg: Config = CONFIG): Router {
  const themesDir = path.join(cfg.configDir, 'themes')
  const router = Router()

  // S-15: custom themes saved by the old cockpit appear in the list unchanged.
  // oldActive carries the old cockpit's settings.json activeTheme so the
  // migration keeps the user's selection, not just their files.
  router.get('/themes', async (_req, res) => {
    let custom: Theme[] = []
    try {
      const files = (await readdir(themesDir)).filter(f => f.endsWith('.json')).sort()
      const docs = await Promise.all(files.map(async f => {
        try { return JSON.parse(await readFile(path.join(themesDir, f), 'utf8')) as unknown }
        catch { return null } // one corrupt file must not sink the list
      }))
      custom = docs.filter((t): t is Theme => validateTheme(t) === null)
    } catch { /* no themes dir yet — empty list, not an error */ }
    let oldActive: string | null = null
    try {
      const settings = JSON.parse(await readFile(path.join(cfg.configDir, 'settings.json'), 'utf8')) as { activeTheme?: unknown }
      if (typeof settings.activeTheme === 'string') oldActive = settings.activeTheme
    } catch { /* no old cockpit settings — nothing to migrate */ }
    res.json({ custom, oldActive })
  })

  return router
}
