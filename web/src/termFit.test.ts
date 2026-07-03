// S-82: a hidden pane never sends a resize to its pty — the policy the
// TerminalView ResizeObserver and ws-open paths consult.
import { describe, expect, it } from 'vitest'
import { shouldSyncResize } from './termFit.js'

describe('S-82: resize sync policy', () => {
  it('S-82: hidden panes never sync, whatever the measured size', () => {
    expect(shouldSyncResize(false, 120, 40)).toBe(false)
  })
  it('S-82: a shown pane syncs real dimensions', () => {
    expect(shouldSyncResize(true, 120, 40)).toBe(true)
  })
  it('S-82: degenerate measurements (hidden-box fit artifacts) are rejected', () => {
    expect(shouldSyncResize(true, 0, 40)).toBe(false)
    expect(shouldSyncResize(true, 1, 1)).toBe(false)
    expect(shouldSyncResize(true, NaN, 40)).toBe(false)
  })
})
