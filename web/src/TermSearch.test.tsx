// @vitest-environment jsdom
// S-77: the find-in-terminal bar — match count display, Enter/Shift+Enter
// navigation, Escape closes (the owner refocuses the terminal).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TermSearch from './TermSearch.js'

afterEach(cleanup)

const setup = (results: { index: number; count: number } | null = null) => {
  const on = { query: vi.fn(), nav: vi.fn(), close: vi.fn() }
  render(<TermSearch onQuery={on.query} onNav={on.nav} onClose={on.close} results={results} />)
  return { on, input: screen.getByPlaceholderText('Find') }
}

describe('S-77: find-in-terminal bar', () => {
  it('S-77: typing queries incrementally; the match count shows index/count', () => {
    const { on, input } = setup({ index: 2, count: 7 })
    fireEvent.change(input, { target: { value: 'error' } })
    expect(on.query).toHaveBeenCalledWith('error')
    expect(screen.getByText('3/7')).toBeTruthy() // 1-based for humans
  })

  it('S-77: Enter goes next, Shift+Enter goes previous, buttons mirror them', () => {
    const { on, input } = setup()
    fireEvent.change(input, { target: { value: 'x' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    fireEvent.click(screen.getByLabelText('Next match'))
    fireEvent.click(screen.getByLabelText('Previous match'))
    expect(on.nav.mock.calls.map(c => c[0])).toEqual(['next', 'prev', 'next', 'prev'])
  })

  it('S-77: Escape (and the ✕) close the bar', () => {
    const { on, input } = setup()
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.click(screen.getByLabelText('Close find'))
    expect(on.close).toHaveBeenCalledTimes(2)
  })

  it('S-77: a query with no matches reads 0/0; an empty query shows nothing', () => {
    const { input } = setup(null)
    expect(screen.queryByText('0/0')).toBeNull()
    fireEvent.change(input, { target: { value: 'zzz' } })
    expect(screen.getByText('0/0')).toBeTruthy()
  })
})
