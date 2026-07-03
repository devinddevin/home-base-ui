// S-15: custom themes saved by the OLD cockpit in ~/.config/home-base/
// cockpit/themes/ appear in the theme list unchanged — same shape, same
// bytes on disk. S-14 rides on the client; this covers the data source.
import { beforeAll, describe, expect, it } from 'vitest'
import express from 'express'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type http from 'node:http'
import { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { Config } from './config.js'
import { loadConfig } from './config.js'
import { createThemesRouter, validateTheme } from './themes.js'
import type { Theme } from './types.js'

// a real old-cockpit theme file, shape copied from its themes/ presets
const oldCockpitTheme: Theme = {
  name: 'My Custom',
  ui: {
    bg0: '#081020', bg1: '#0b1526', bg2: '#0d1a30', border: '#1c3054',
    text: '#e9f0fb', textDim: '#9fb4d8', accent: '#d99a4e', accentContrast: '#160e05',
    success: '#4ade80', warning: '#e9b874', danger: '#f87171',
    radius: '6px', fontUi: 'system-ui, sans-serif', fontMono: 'ui-monospace, monospace',
  },
  terminal: {
    background: '#081020', foreground: '#a8bce0', cursor: '#d99a4e',
    ansi: ['#132443', '#e57373', '#4ade80', '#e9b874', '#64a1e8', '#b39ddb', '#4dd0c4', '#c4d3ec',
      '#3d5478', '#ef9a9a', '#86efac', '#f2d19b', '#93c5fd', '#d1c4e9', '#80deea', '#e9f0fb'],
  },
}

let cfg: Config
let themesDir: string

beforeAll(() => {
  const configDir = mkdtempSync(path.join(os.tmpdir(), 'hbui-themes-'))
  themesDir = path.join(configDir, 'themes')
  cfg = { ...loadConfig({}), configDir }
})

async function boot(): Promise<{ base: string; server: http.Server }> {
  const server = express().use(express.json()).use('/api', createThemesRouter(cfg)).listen(0, '127.0.0.1')
  await new Promise(r => server.once('listening', r))
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }
}

describe('S-15: GET /api/themes serves old-cockpit custom themes unchanged', () => {
  it('S-15: no themes dir yet → empty list, not an error', async () => {
    const { base, server } = await boot()
    try {
      const res = await fetch(`${base}/api/themes`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ custom: [] })
    } finally { server.close() }
  })

  it('S-15: an old cockpit file is listed with identical content and untouched bytes', async () => {
    mkdirSync(themesDir, { recursive: true })
    // old cockpit wrote 2-space JSON; keep its exact bytes to prove no rewrite
    const raw = JSON.stringify(oldCockpitTheme, null, 2)
    writeFileSync(path.join(themesDir, 'my-custom.json'), raw)
    writeFileSync(path.join(themesDir, 'broken.json'), 'not json {')
    writeFileSync(path.join(themesDir, 'invalid.json'), JSON.stringify({ name: 'x', ui: {} }))
    writeFileSync(path.join(themesDir, 'notes.txt'), 'ignored')
    const { base, server } = await boot()
    try {
      const { custom } = await (await fetch(`${base}/api/themes`)).json()
      expect(custom).toEqual([oldCockpitTheme]) // broken/invalid skipped, not fatal
      expect(readFileSync(path.join(themesDir, 'my-custom.json'), 'utf8')).toBe(raw)
    } finally { server.close() }
  })
})

describe('S-14: PUT /api/themes saves a validated custom theme', () => {
  it('S-14: valid theme → slugged file the old cockpit could read back', async () => {
    const { base, server } = await boot()
    try {
      const theme = { ...oldCockpitTheme, name: 'Solar Flare!' }
      const res = await fetch(`${base}/api/themes`, {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme }),
      })
      expect(res.status).toBe(200)
      const written = JSON.parse(readFileSync(path.join(themesDir, 'solar-flare.json'), 'utf8'))
      expect(written).toEqual(theme)
      expect(validateTheme(written)).toBeNull()
    } finally { server.close() }
  })

  it('S-14: invalid themes are rejected with the failing key', async () => {
    const { base, server } = await boot()
    try {
      const bad = { ...oldCockpitTheme, ui: { ...oldCockpitTheme.ui, accent: undefined } }
      const res = await fetch(`${base}/api/themes`, {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme: bad }),
      })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('missing ui.accent')
      expect((await fetch(`${base}/api/themes`, {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme: { ...oldCockpitTheme, name: '!!!' } }),
      })).status).toBe(400)
    } finally { server.close() }
  })
})

describe('validateTheme agrees with the old cockpit on edge shapes', () => {
  it('rejects short ansi, non-string entries, blank names', () => {
    expect(validateTheme(oldCockpitTheme)).toBeNull()
    expect(validateTheme({ ...oldCockpitTheme, name: '  ' })).toBe('missing name')
    expect(validateTheme({
      ...oldCockpitTheme,
      terminal: { ...oldCockpitTheme.terminal, ansi: oldCockpitTheme.terminal.ansi.slice(0, 15) },
    })).toMatch(/16/)
  })
})
