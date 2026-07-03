// @vitest-environment jsdom
// S-10: component test for palette filtering + keyboard flow (architecture.md
// test strategy: "UI: component tests for palette filtering").
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PaletteAction } from './actions.js'
import Palette from './Palette.js'

afterEach(cleanup)

const action = (id: string, title: string, run = () => {}): PaletteAction => ({ id, title, run })

function renderPalette(actions: PaletteAction[], onClose = vi.fn()) {
  render(<Palette actions={actions} onClose={onClose} />)
  const input = screen.getByPlaceholderText<HTMLInputElement>('Type to jump or act…')
  return { input, onClose }
}

const itemTitles = () =>
  [...document.querySelectorAll('.pal-item:not(.hint) > span:first-child')].map(e => e.textContent)
const highlighted = () => document.querySelector('.pal-item.on')?.textContent

describe('S-10: palette filtering and keyboard-only execution', () => {
  const fixtures = [
    action('a', 'alpha — new terminal'),
    action('b', 'beta — new terminal'),
    action('c', 'jump to claude · alpha'),
  ]

  it('S-10: starts with every action listed and the first highlighted', () => {
    renderPalette(fixtures)
    expect(itemTitles()).toHaveLength(3)
    expect(highlighted()).toContain('alpha — new terminal')
  })

  it('S-10: typing fuzzy-filters the list live', () => {
    const { input } = renderPalette(fixtures)
    fireEvent.change(input, { target: { value: 'beta' } })
    expect(itemTitles()).toEqual(['beta — new terminal'])
    fireEvent.change(input, { target: { value: 'zzz' } })
    expect(itemTitles()).toHaveLength(0)
    expect(document.querySelector('.pal-list')?.textContent).toContain('no matches')
  })

  it('S-10: arrows move the highlight; Enter runs the highlighted result and closes', () => {
    const ran: string[] = []
    const { input, onClose } = renderPalette([
      action('a', 'alpha — new terminal', () => ran.push('a')),
      action('b', 'beta — new terminal', () => ran.push('b')),
    ])
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(highlighted()).toContain('beta')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(ran).toEqual(['b'])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('S-10: selection resets to the top result after the query changes', () => {
    const ran: string[] = []
    const { input } = renderPalette([
      action('a', 'alpha — new terminal', () => ran.push('a')),
      action('b', 'beta — new terminal', () => ran.push('b')),
      action('c', 'jump to claude · alpha', () => ran.push('c')),
    ])
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.change(input, { target: { value: 'beta' } })
    fireEvent.keyDown(input, { key: 'Enter' }) // must not fire the stale index
    expect(ran).toEqual(['b'])
  })

  it('S-10: Enter on an empty list is a no-op — nothing runs, nothing closes', () => {
    // Escape-to-close moved to the overlay host's dialog cancel (S-64,
    // ModalHost.test.tsx); the palette itself only owns arrows + Enter.
    const run = vi.fn()
    const { input, onClose } = renderPalette([action('a', 'alpha', run)])
    fireEvent.change(input, { target: { value: 'zzz' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(run).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('S-81: rows advertise their key binding', () => {
  it('S-81: an action with a binding renders it as a kbd; others render none', () => {
    renderPalette([
      { id: 'nav', title: 'Go to Overview', binding: 'Alt+0', run: () => {} },
      action('plain', 'New terminal (~)'),
    ])
    expect(screen.getByText('Alt+0').tagName.toLowerCase()).toBe('kbd')
    expect(document.querySelectorAll('kbd.bind')).toHaveLength(1)
  })
})
