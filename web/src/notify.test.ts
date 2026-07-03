// S-8: a session flipping to waiting fires a Web Notification (when granted)
// and badges the app icon with the waiting count.
// S-23: denied permission still surfaces waiting everywhere else — no error,
// no re-prompt loop.
import { describe, expect, it } from 'vitest'
import type { SessionInfo } from './api.js'
import { createNotifier, type NotifyDeps } from './notify.js'

const session = (id: string, status: SessionInfo['status']): SessionInfo =>
  ({ id, kind: 'claude', cwd: '/p/alpha', status })

function fakeDeps(permission: NotificationPermission, grantOnRequest: NotificationPermission = 'granted') {
  const calls = { shows: [] as string[], badges: [] as number[], clears: 0, titles: [] as string[], requests: 0 }
  const deps: NotifyDeps = {
    permission: () => permission,
    requestPermission: async () => {
      calls.requests++
      permission = grantOnRequest
      return grantOnRequest
    },
    show: (_title, body) => { calls.shows.push(body) },
    setBadge: n => calls.badges.push(n),
    clearBadge: () => { calls.clears++ },
    setTitle: t => calls.titles.push(t),
  }
  return { deps, calls }
}

describe('S-8: waiting sessions notify, badge, and retitle', () => {
  it('S-8: a running→waiting edge shows a notification and badges the count', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'running')])
    await n.onSessions([session('a', 'waiting')])
    expect(calls.shows).toEqual(['claude · alpha is waiting for input'])
    expect(calls.badges.at(-1)).toBe(1)
    expect(calls.titles.at(-1)).toBe('(1 waiting) Home Base')
  })

  it('S-8: a session that stays waiting does not re-notify', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting')])
    await n.onSessions([session('a', 'waiting')])
    expect(calls.shows).toHaveLength(1)
  })

  it('S-9: input flipping it back clears the badge and title', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')])
    await n.onSessions([session('a', 'running'), session('b', 'waiting')])
    expect(calls.badges).toEqual([2, 1])
    await n.onSessions([session('a', 'running'), session('b', 'running')])
    expect(calls.clears).toBe(1)
    expect(calls.titles.at(-1)).toBe('Home Base')
  })
})

describe('S-23: denied or undecided permission degrades quietly', () => {
  it('S-23: denied → no notification, no prompt, but badge/title still update', async () => {
    const { deps, calls } = fakeDeps('denied')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting')])
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')])
    expect(calls.shows).toHaveLength(0)
    expect(calls.requests).toBe(0)
    expect(calls.badges.at(-1)).toBe(2)
    expect(calls.titles.at(-1)).toBe('(2 waiting) Home Base')
  })

  it('S-23: default permission asks exactly once, ever — no re-prompt loop', async () => {
    const { deps, calls } = fakeDeps('default', 'denied')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting')])
    await n.onSessions([session('a', 'running')])
    await n.onSessions([session('a', 'waiting')])
    await n.onSessions([session('b', 'waiting'), session('a', 'waiting')])
    expect(calls.requests).toBe(1)
    expect(calls.shows).toHaveLength(0)
  })

  it('S-8: a granted request notifies for the sessions that triggered it', async () => {
    const { deps, calls } = fakeDeps('default', 'granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting')])
    expect(calls.requests).toBe(1)
    expect(calls.shows).toEqual(['claude · alpha is waiting for input'])
  })

  it('S-8/S-9: a session that resumed during the pending ask does not fire a stale notification', async () => {
    const { deps, calls } = fakeDeps('default')
    let resolveAsk!: (p: NotificationPermission) => void
    deps.requestPermission = () => {
      calls.requests++
      return new Promise(r => { resolveAsk = r })
    }
    const n = createNotifier(deps)
    const suspended = n.onSessions([session('a', 'waiting')]) // prompts, suspends
    await n.onSessions([session('a', 'running')]) // user answered the terminal instead
    resolveAsk('granted')
    await suspended
    expect(calls.shows).toHaveLength(0) // 'a' no longer needs you
  })

  it('S-8: edges arriving while the permission ask is pending are not dropped', async () => {
    const { deps, calls } = fakeDeps('default')
    let resolveAsk!: (p: NotificationPermission) => void
    deps.requestPermission = () => {
      calls.requests++
      return new Promise(r => { resolveAsk = r })
    }
    const n = createNotifier(deps)
    const first = n.onSessions([{ ...session('a', 'waiting'), cwd: '/p/alpha' }])
    const second = n.onSessions([session('a', 'waiting'), { ...session('b', 'waiting'), cwd: '/p/beta' }])
    resolveAsk('granted')
    await Promise.all([first, second])
    expect(calls.requests).toBe(1)
    expect(calls.shows.sort()).toEqual([
      'claude · alpha is waiting for input',
      'claude · beta is waiting for input',
    ])
  })
})
