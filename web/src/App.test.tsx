// @vitest-environment jsdom
// S-63 wiring: App keeps ONE overlay state, so Ctrl+K while the appearance
// panel is open swaps to the palette — through App's real keyboard handler
// and activity-bar button, not a re-implementation. Boot fetches are stubbed
// with empty results; the SSE stream hangs (never resolves) like an idle one.
// S-66/S-67 wiring: the tab strip's scroll-into-view and middle-click-close
// run against restored placeholder tabs (no xterm needed in jsdom).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.js'
import { stubBootFetch, stubStripApis } from './testing/bootStubs.js'
import { installDialogPolyfill } from './testing/jsdomDialog.js'

installDialogPolyfill()

const stubFetch = stubBootFetch

let restoreStripApis: () => void
beforeEach(() => {
  restoreStripApis = stubStripApis()
  stubFetch()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  restoreStripApis()
})

// two dead sessions restore as cheap placeholder tabs — a populated strip
// without spawning terminals
const TWO_TABS = {
  layout: {
    tabs: [
      { kind: 'session', spawnKind: 'bash', cwd: '/p/one' },
      { kind: 'session', spawnKind: 'bash', cwd: '/p/two' },
    ],
    right: [], active: 0,
  },
}

describe('S-66: the strip keeps the active tab in view', () => {
  it('S-66: focusing a tab scrolls .tab.on into view', async () => {
    stubFetch(TWO_TABS)
    render(<App />)
    const tab = (await screen.findByText('Terminal · two')).closest('.tab')!
    const spy = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>
    spy.mockClear()
    fireEvent.click(tab)
    expect(document.querySelector('.tab.on')?.textContent).toContain('Terminal · two')
    expect(spy).toHaveBeenCalledWith({ inline: 'nearest', block: 'nearest' })
  })

  it('S-66: the strip is a fixed-height scroller that fades its overflow edge', () => {
    // the scroll/fade halves live in CSS — audit the contract shell.css owes
    const css = readFileSync(join(__dirname, 'shell.css'), 'utf8')
    const tabs = css.match(/\.tabs \{([^}]*)\}/)?.[1] ?? ''
    expect(tabs).toContain('height: 36px')
    expect(tabs).toContain('overflow-x: auto')
    // scroll-position-aware fades: each clipped edge fades independently
    expect(css).toMatch(/\.tabs\.overflowing\.fade-r \{[^}]*mask-image: linear-gradient\(90deg/)
    expect(css).toMatch(/\.tabs\.overflowing\.fade-l \{[^}]*mask-image: linear-gradient\(90deg, transparent/)
  })
})

describe('S-67: middle-click closes a tab', () => {
  it('S-67: auxclick with the middle button closes; other buttons do not', async () => {
    stubFetch(TWO_TABS)
    render(<App />)
    const tab = (await screen.findByText('Terminal · one')).closest('.tab')!
    // testing-library has no auxClick helper — dispatch the real event
    const aux = (button: number) =>
      fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }))
    aux(2) // right button: not a close
    expect(screen.queryByText('Terminal · one')).toBeTruthy()
    aux(1)
    expect(screen.queryByText('Terminal · one')).toBeNull()
    expect(screen.queryByText('Terminal · two')).toBeTruthy()
  })
})

describe('S-67: the nested close button stays keyboard-activatable', () => {
  it('S-67: Enter on the ✕ is not swallowed by the tab keydown handler', async () => {
    stubFetch(TWO_TABS)
    render(<App />)
    const tab = (await screen.findByText('Terminal · one')).closest('.tab')!
    const x = tab.querySelector('.x')!
    // the UA turns Enter-on-a-button into a click; a preventDefault bubbling
    // up to the tab's handler would cancel that activation (review finding)
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    fireEvent(x, enter)
    expect(enter.defaultPrevented).toBe(false)
    fireEvent.click(x) // the activation the UA would synthesize
    expect(screen.queryByText('Terminal · one')).toBeNull()
    // Enter on the tab itself still activates the tab (and eats the keydown)
    const tabTwo = (await screen.findByText('Terminal · two')).closest('.tab')!
    const tabEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    fireEvent(tabTwo, tabEnter)
    expect(tabEnter.defaultPrevented).toBe(true)
    expect(document.querySelector('.tab.on')?.textContent).toContain('Terminal · two')
  })

  it('S-68: Delete on a focused tab closes it (APG tabs keyboard path)', async () => {
    stubFetch(TWO_TABS)
    render(<App />)
    const tab = (await screen.findByText('Terminal · one')).closest('.tab')!
    fireEvent.keyDown(tab, { key: 'Delete' })
    expect(screen.queryByText('Terminal · one')).toBeNull()
    expect(screen.queryByText('Terminal · two')).toBeTruthy()
    // DOM focus follows the selection — the focused element unmounted, and
    // keyboard users must not be dumped on <body> (judge finding)
    await vi.waitFor(() => {
      expect(document.activeElement?.className).toContain('tab')
      expect(document.activeElement?.textContent).toContain('Terminal · two')
    })
  })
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
