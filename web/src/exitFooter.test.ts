// S-84: exited-session footer keys — Enter closes, R reruns, bare keys only.
import { describe, expect, it } from 'vitest'
import { footerAction } from './exitFooter.js'

describe('S-84: exit footer key policy', () => {
  it('S-84: Enter closes, R (either case) reruns', () => {
    expect(footerAction({ key: 'Enter' })).toBe('close')
    expect(footerAction({ key: 'r' })).toBe('rerun')
    expect(footerAction({ key: 'R' })).toBe('rerun')
  })
  it('S-84: modifier chords never trigger — Ctrl+R is reload, not rerun', () => {
    expect(footerAction({ key: 'r', ctrlKey: true })).toBeNull()
    expect(footerAction({ key: 'r', altKey: true })).toBeNull()
    expect(footerAction({ key: 'Enter', metaKey: true })).toBeNull()
  })
  it('S-84: other keys do nothing', () => {
    expect(footerAction({ key: 'Escape' })).toBeNull()
    expect(footerAction({ key: 'x' })).toBeNull()
  })
})
