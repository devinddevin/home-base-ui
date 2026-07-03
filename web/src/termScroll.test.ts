// S-79: the jump-to-bottom pill counts lines that arrived while scrolled up
// and disappears the moment the viewport touches bottom.
import { describe, expect, it } from 'vitest'
import { newLinesBelow } from './termScroll.js'

describe('S-79: new-line counting for the jump pill', () => {
  it('S-79: at the bottom there is nothing to jump to', () => {
    expect(newLinesBelow(true, 500, 480)).toBe(0)
  })
  it('S-79: scrolled up, the count is the base advance since the anchor', () => {
    expect(newLinesBelow(false, 500, 480)).toBe(20)
  })
  it('S-79: scrolled up with no new output shows no pill', () => {
    expect(newLinesBelow(false, 480, 480)).toBe(0)
  })
  it('S-79: a trimmed scrollback cannot go negative', () => {
    expect(newLinesBelow(false, 470, 480)).toBe(0)
  })
})
