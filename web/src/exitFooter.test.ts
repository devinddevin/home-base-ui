// S-84: exited-session footer keys — Enter closes, R reruns, focus-gated.
import { describe, expect, it } from 'vitest'
import { footerAction } from './exitFooter.js'

describe('S-84: exit footer key policy', () => {
  it('S-84: Enter closes, R (either case) reruns', () => {
    expect(footerAction('Enter', true)).toBe('close')
    expect(footerAction('r', true)).toBe('rerun')
    expect(footerAction('R', true)).toBe('rerun')
  })
  it('S-84: an unfocused pane ignores the keys entirely', () => {
    expect(footerAction('Enter', false)).toBeNull()
    expect(footerAction('r', false)).toBeNull()
  })
  it('S-84: other keys do nothing', () => {
    expect(footerAction('Escape', true)).toBeNull()
    expect(footerAction('x', true)).toBeNull()
  })
})
