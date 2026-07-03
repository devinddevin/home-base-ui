// S-17: the PWA manifest supplies name/icons/display so the installed app
// opens as its own window with the window-controls-overlay titlebar.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MIDNIGHT } from './theme.js'

const webDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(webDir, 'public', 'manifest.webmanifest'), 'utf8'))

describe('S-17: PWA manifest', () => {
  it('S-17: names the app and opens standalone with a WCO titlebar', () => {
    expect(manifest.name).toBe('Home Base')
    expect(manifest.display).toBe('standalone')
    expect(manifest.display_override).toContain('window-controls-overlay')
    expect(manifest.start_url).toBe('/')
  })

  it('S-17: supplies installable icon sizes and the files exist', () => {
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png')
      expect(fs.existsSync(path.join(webDir, 'public', icon.src.replace(/^\//, '')))).toBe(true)
    }
  })

  it('S-17: index.html links the manifest and theme color', () => {
    const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8')
    expect(html).toContain('rel="manifest"')
    expect(html).toContain('name="theme-color"')
  })
})

// T-13 owns this sync (T-10 note): manifest/index.html can't read CSS vars,
// so their literal hexes must equal the midnight preset the shell boots with.
describe('S-14/S-17: install-time colors stay in sync with the midnight preset', () => {
  it('manifest colors equal midnight tokens', () => {
    expect(manifest.background_color).toBe(MIDNIGHT.ui.bg0)
    expect(manifest.theme_color).toBe(MIDNIGHT.vars?.['--bg-chrome'])
  })

  it('index.html boot colors equal midnight tokens', () => {
    const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8')
    expect(html).toContain(`content="${MIDNIGHT.vars?.['--bg-chrome']}"`)
    expect(html).toContain(`background: ${MIDNIGHT.ui.bg0}`)
    expect(html).toContain(`color: ${MIDNIGHT.ui.text}`)
  })

  it('shell.css static fallback matches the preset it mirrors', () => {
    const css = fs.readFileSync(path.join(webDir, 'src', 'shell.css'), 'utf8')
    const root = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')))
    expect(root).toContain(`--bg0: ${MIDNIGHT.ui.bg0}`)
    expect(root).toContain(`--bg-chrome: ${MIDNIGHT.vars?.['--bg-chrome']}`)
    expect(root).toContain(`--accent: ${MIDNIGHT.ui.accent}`)
  })
})
