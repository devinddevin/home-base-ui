// S-83: failure toasts — auto-dismiss, hover pins, action (Retry) runs and
// dismisses; the store is pure so the policy is testable without DOM.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllToasts, dismissToast, listToasts, pinToast, pushToast, subscribeToasts, unpinToast } from './toasts.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  clearAllToasts()
  vi.useRealTimers()
})

describe('S-83: toast lifecycle', () => {
  it('S-83: a pushed toast auto-dismisses after the timeout', () => {
    pushToast('spawn failed')
    expect(listToasts()).toHaveLength(1)
    vi.advanceTimersByTime(6001)
    expect(listToasts()).toHaveLength(0)
  })

  it('S-83: pinning stops the clock; unpinning re-arms it in full', () => {
    const id = pushToast('scaffold failed')
    vi.advanceTimersByTime(5000)
    pinToast(id) // hover
    vi.advanceTimersByTime(60000)
    expect(listToasts()).toHaveLength(1) // pinned toasts never expire
    unpinToast(id)
    vi.advanceTimersByTime(6001)
    expect(listToasts()).toHaveLength(0)
  })

  it('S-83: manual dismiss removes and cancels; subscribers hear every change', () => {
    const events: number[] = []
    const off = subscribeToasts(() => events.push(listToasts().length))
    const id = pushToast('x')
    dismissToast(id)
    expect(events).toEqual([1, 0])
    off()
    vi.advanceTimersByTime(10000) // no stray timer fires after dismiss
    expect(listToasts()).toHaveLength(0)
  })

  it('S-83: toasts stack in push order and carry their action', () => {
    pushToast('first')
    const run = vi.fn()
    pushToast('second', { action: { label: 'Retry', run } })
    expect(listToasts().map(t => t.text)).toEqual(['first', 'second'])
    listToasts()[1]!.action!.run()
    expect(run).toHaveBeenCalledOnce()
  })
})
