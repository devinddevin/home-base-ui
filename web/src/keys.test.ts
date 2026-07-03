// S-81: Alt+1…9 / Alt+←→ / Alt+W / Alt+0 resolve to tab intents — the model
// the window listener dispatches while a terminal holds focus.
import { describe, expect, it } from 'vitest'
import { altIntent, cycleTab } from './keys.js'

const ORDER = ['ov', 'a', 'b', 'c']
const key = (k: string, over: Partial<KeyboardEvent> = {}) =>
  ({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, key: k, ...over })

describe('S-81: the Alt keyboard model', () => {
  it('S-81: Alt+0 focuses Overview; Alt+N focuses the Nth tab', () => {
    expect(altIntent(key('0'), ORDER, 'b')).toEqual({ type: 'focus', id: 'ov' })
    expect(altIntent(key('1'), ORDER, 'ov')).toEqual({ type: 'focus', id: 'a' })
    expect(altIntent(key('3'), ORDER, 'ov')).toEqual({ type: 'focus', id: 'c' })
    expect(altIntent(key('9'), ORDER, 'ov')).toBeNull() // no ninth tab
  })

  it('S-81: Alt+arrows cycle in strip order and wrap', () => {
    expect(altIntent(key('ArrowRight'), ORDER, 'c')).toEqual({ type: 'focus', id: 'ov' })
    expect(altIntent(key('ArrowLeft'), ORDER, 'ov')).toEqual({ type: 'focus', id: 'c' })
    expect(cycleTab(ORDER, 'a', 1)).toBe('b')
  })

  it('S-81: Alt+W closes the current tab but never Overview', () => {
    expect(altIntent(key('w'), ORDER, 'b')).toEqual({ type: 'close', id: 'b' })
    expect(altIntent(key('w'), ORDER, 'ov')).toBeNull()
  })

  it('S-81: other modifiers and plain keys resolve to nothing', () => {
    expect(altIntent(key('1', { ctrlKey: true }), ORDER, 'a')).toBeNull()
    expect(altIntent(key('1', { altKey: false }), ORDER, 'a')).toBeNull()
    expect(altIntent(key('j'), ORDER, 'a')).toBeNull() // Alt+J is the waiting jump, elsewhere
  })
})
