// Shared jsdom scaffolding for tests that render the whole App shell.
// One model of App's boot fetches — an unmodeled URL fails loudly instead of
// silently feeding {} (review finding) — plus the strip's browser APIs jsdom
// lacks (ResizeObserver, scrollIntoView).
import { vi } from 'vitest'

const json = (data: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) } as Response)

export const stubBootFetch = (prefs: Record<string, unknown> = {}) =>
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/sessions/events')) return new Promise<Response>(() => {})
    if (url.includes('/api/sessions')) return json([])
    if (url.includes('/api/projects')) return json([])
    if (url.includes('/api/gh')) return json({ connected: false })
    if (url.includes('/api/themes')) return json({ custom: [], oldActive: null })
    if (url.includes('/api/prefs')) return json(prefs)
    throw new Error(`boot fetch stub: unmodeled URL ${url}`)
  }))

/** Returns the restore fn — vi.unstubAllGlobals() cannot undo a prototype
 * patch, so tests must call this in afterEach or leak into other files. */
export const stubStripApis = () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const original = Element.prototype.scrollIntoView as typeof Element.prototype.scrollIntoView | undefined
  Element.prototype.scrollIntoView = vi.fn()
  return () => {
    if (original) Element.prototype.scrollIntoView = original
    else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  }
}
