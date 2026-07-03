// @vitest-environment jsdom
// S-63 wiring: App keeps ONE overlay state, so Ctrl+K while the appearance
// panel is open swaps to the palette — through App's real keyboard handler
// and activity-bar button, not a re-implementation. Boot fetches are stubbed
// with empty results; the SSE stream hangs (never resolves) like an idle one.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.js'
import { installDialogPolyfill } from './testing/jsdomDialog.js'

installDialogPolyfill()

const json = (data: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) } as Response)

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/sessions/events')) return new Promise<Response>(() => {})
    if (url.includes('/api/sessions')) return json([])
    if (url.includes('/api/projects')) return json([])
    if (url.includes('/api/gh')) return json({ connected: false })
    if (url.includes('/api/themes')) return json({ custom: [], oldActive: null })
    if (url.includes('/api/prefs')) return json({})
    // an unknown endpoint means App grew a boot call this stub doesn't model —
    // fail loudly instead of silently feeding it {} (review finding)
    throw new Error(`App.test fetch stub: unmodeled URL ${url}`)
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('S-63: App holds at most one overlay', () => {
  it('S-63: Ctrl+K while the appearance panel is open yields the palette, not a stack', async () => {
    render(<App />)

    fireEvent.click(await screen.findByTitle('Appearance'))
    expect(document.querySelector('.ap-h')?.textContent).toBe('Appearance')

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.getByPlaceholderText('Type to jump or act…')).toBeTruthy()
    expect(document.querySelector('.ap-h')).toBeNull() // appearance replaced
    expect(document.querySelectorAll('dialog')).toHaveLength(1)

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true }) // toggle: closes
    expect(screen.queryByPlaceholderText('Type to jump or act…')).toBeNull()
  })
})
