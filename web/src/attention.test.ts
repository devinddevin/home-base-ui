// S-74: activity indicator predicate; S-75: waiting-session focus cycle.
import { describe, expect, it } from 'vitest'
import type { SessionInfo } from './api.js'
import { hasActivity, nextWaiting } from './attention.js'

const s = (over: Partial<SessionInfo>): SessionInfo =>
  ({ id: 'x', kind: 'bash', cwd: '/p', status: 'running', ...over })

describe('S-74: activity shows for unseen output on non-visible sessions', () => {
  it('S-74: newer output than last viewing → active', () => {
    expect(hasActivity(s({ lastOutputAt: 200 }), 100, false)).toBe(true)
  })
  it('S-74: viewing clears it (seenAt catches up)', () => {
    expect(hasActivity(s({ lastOutputAt: 200 }), 200, false)).toBe(false)
  })
  it('S-74: a visible session never shows the indicator', () => {
    expect(hasActivity(s({ lastOutputAt: 200 }), 100, true)).toBe(false)
  })
  it('S-74: exited sessions and silent sessions never show it', () => {
    expect(hasActivity(s({ lastOutputAt: 200, status: 'exited' }), 100, false)).toBe(false)
    expect(hasActivity(s({ lastOutputAt: null }), undefined, false)).toBe(false)
  })
  it('S-74: never-viewed sessions show it as soon as output lands', () => {
    expect(hasActivity(s({ lastOutputAt: 1 }), undefined, false)).toBe(true)
  })
})

describe('S-75: the waiting cycle', () => {
  const list = [
    s({ id: 'a', status: 'waiting' }),
    s({ id: 'b', status: 'running' }),
    s({ id: 'c', status: 'waiting' }),
  ]
  it('S-75: from a non-waiting tab, the first waiting session', () => {
    expect(nextWaiting(list, 'b')?.id).toBe('a')
    expect(nextWaiting(list, null)?.id).toBe('a')
  })
  it('S-75: from a waiting session, the NEXT one — and it wraps', () => {
    expect(nextWaiting(list, 'a')?.id).toBe('c')
    expect(nextWaiting(list, 'c')?.id).toBe('a')
  })
  it('S-75: nothing waiting → null', () => {
    expect(nextWaiting([s({ id: 'a' })], null)).toBeNull()
  })
})
