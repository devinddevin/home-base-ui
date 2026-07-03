// @vitest-environment jsdom
// T-16: the single overlay host. S-63 — at most one overlay is open at a
// time; opening another replaces the first. S-64 — Escape and backdrop click
// close it, and focus returns to the element focused before it opened.
// jsdom's <dialog> is a stub (see testing/jsdomDialog.ts), so showModal/close are
// polyfilled and Escape is exercised by dispatching a cancelable `cancel`
// event on the dialog (exactly what the UA fires).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installDialogPolyfill } from './testing/jsdomDialog.js'
import ModalHost, { type OverlayId } from './ModalHost.js'
import { togglePalette } from './App.js'

installDialogPolyfill()
afterEach(cleanup)

const host = (open: OverlayId | null, onClose: () => void) => (
  <>
    <button data-testid="opener">opener</button>
    <ModalHost open={open} onClose={onClose} label="test overlay">
      {open === 'palette' && <div data-testid="palette-content">palette</div>}
      {open === 'appearance' && <div data-testid="appearance-content">appearance</div>}
    </ModalHost>
  </>
)

const dialog = () => document.querySelector('dialog')!

describe('S-63: at most one overlay', () => {
  it('S-63: switching appearance → palette swaps the content in the one open dialog', () => {
    const onClose = vi.fn()
    const { rerender } = render(host('appearance', onClose))
    expect(dialog().open).toBe(true)
    expect(screen.getByTestId('appearance-content')).toBeTruthy()

    rerender(host('palette', onClose))
    expect(screen.getByTestId('palette-content')).toBeTruthy()
    expect(screen.queryByTestId('appearance-content')).toBeNull()
    expect(dialog().open).toBe(true) // same dialog, still open — no close/reopen
    expect(document.querySelectorAll('dialog')).toHaveLength(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('S-63: the Ctrl+K handler replaces whatever overlay is up — never stacks', () => {
    // App's keyboard handler routes through this: Ctrl+K while the
    // appearance panel is open yields the palette, not two overlays.
    expect(togglePalette('appearance')).toBe('palette')
    expect(togglePalette(null)).toBe('palette')
    expect(togglePalette('palette')).toBeNull() // and re-pressing closes it
  })
})

describe('S-64: Escape / backdrop close + focus restore', () => {
  it('S-64: Escape (dialog cancel) closes via onClose and focus returns to the opener', () => {
    const onClose = vi.fn()
    const { rerender } = render(host(null, onClose))
    const opener = screen.getByTestId('opener')
    opener.focus()

    rerender(host('palette', onClose))
    expect(dialog().open).toBe(true)

    fireEvent(dialog(), new Event('cancel', { cancelable: true }))
    expect(onClose).toHaveBeenCalledOnce()

    rerender(host(null, onClose)) // the parent owns the state; it closes
    expect(dialog().open).toBe(false)
    expect(document.activeElement).toBe(opener)
  })

  it('S-64: backdrop click closes; clicks inside the content do not', () => {
    const onClose = vi.fn()
    render(host('palette', onClose))

    fireEvent.click(screen.getByTestId('palette-content'))
    expect(onClose).not.toHaveBeenCalled()

    // a backdrop click targets the <dialog> element itself
    fireEvent.click(dialog())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('S-64: unmounting while open restores focus to the pre-open element', () => {
    // the opener lives outside the React tree so it survives unmount
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const { unmount } = render(
      <ModalHost open="appearance" onClose={vi.fn()} label="test overlay">
        <div>appearance</div>
      </ModalHost>,
    )
    expect(dialog().open).toBe(true)
    unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })
})
