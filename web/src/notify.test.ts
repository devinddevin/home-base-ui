// S-8: a session flipping to waiting fires a Web Notification (when granted)
// and badges the app icon with the waiting count.
// S-23: denied permission still surfaces waiting everywhere else — no error,
// no re-prompt loop.
// S-75: document.title carries the waiting count; the favicon carries a badge.
// S-76: notifications are tagged per session (reload replaces, never stacks),
// coalesce when several sessions wait, and clicking one focuses that session.
import { describe, expect, it } from 'vitest'
import type { SessionInfo } from './api.js'
import { COALESCED_TAG, createNotifier, type NotifyDeps } from './notify.js'

const session = (id: string, status: SessionInfo['status']): SessionInfo =>
  ({ id, kind: 'claude', cwd: '/p/alpha', status })

interface Shown { body: string; tag: string; onClick?: () => void }

function fakeDeps(permission: NotificationPermission, grantOnRequest: NotificationPermission = 'granted') {
  const calls = {
    shows: [] as Shown[], badges: [] as number[], clears: 0,
    titles: [] as string[], requests: 0, favicons: [] as boolean[],
    closed: [] as string[],
  }
  const deps: NotifyDeps = {
    permission: () => permission,
    requestPermission: async () => {
      calls.requests++
      permission = grantOnRequest
      return grantOnRequest
    },
    show: (_title, body, tag, onClick) => { calls.shows.push({ body, tag, onClick }) },
    close: tag => calls.closed.push(tag),
    setBadge: n => calls.badges.push(n),
    clearBadge: () => { calls.clears++ },
    setTitle: t => calls.titles.push(t),
    setFaviconBadge: on => calls.favicons.push(on),
  }
  return { deps, calls }
}

describe('S-8: waiting sessions notify, badge, and retitle', () => {
  it('S-8/S-72: a running→waiting edge notifies with the product-name label', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'running')])
    await n.onSessions([session('a', 'waiting')])
    expect(calls.shows.map(s => s.body)).toEqual(['Claude Code · alpha is waiting for input'])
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

  it('S-9/S-75: input flipping it back clears badge, title, and favicon', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')])
    await n.onSessions([session('a', 'running'), session('b', 'waiting')])
    expect(calls.badges).toEqual([2, 1])
    await n.onSessions([session('a', 'running'), session('b', 'running')])
    expect(calls.clears).toBe(1)
    expect(calls.titles.at(-1)).toBe('Home Base')
    expect(calls.favicons).toEqual([true, true, false])
  })
})

describe('S-76: tags, coalescing, and click-through', () => {
  it('S-76: per-session tags — a reload re-fire replaces instead of stacking', async () => {
    const { deps, calls } = fakeDeps('granted')
    // two notifier lifetimes = a reload; the still-waiting session re-fires
    await createNotifier(deps).onSessions([session('a', 'waiting')])
    await createNotifier(deps).onSessions([session('a', 'waiting')])
    expect(calls.shows).toHaveLength(2)
    expect(calls.shows[0]!.tag).toBe('session:a')
    expect(calls.shows[1]!.tag).toBe('session:a') // same tag → browser replaces
  })

  it('S-76: several sessions waiting coalesce into one tagged notification', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')])
    expect(calls.shows).toHaveLength(1)
    expect(calls.shows[0]).toMatchObject({ body: '2 sessions are waiting for input', tag: COALESCED_TAG })
  })

  it('S-76: clicking a notification focuses that session', async () => {
    const focused: string[] = []
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps, id => focused.push(id))
    await n.onSessions([session('a', 'waiting')])
    calls.shows[0]!.onClick?.()
    expect(focused).toEqual(['a'])
  })

  it('S-76: the coalesced click jumps to the freshest waiter', async () => {
    const focused: string[] = []
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps, id => focused.push(id))
    await n.onSessions([session('a', 'waiting')])
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')])
    calls.shows.at(-1)!.onClick?.()
    expect(focused).toEqual(['b'])
  })

  it('S-76: coalescing dismisses the earlier per-session notifications', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting')]) // single, tag session:a
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')])
    expect(calls.closed).toEqual(['session:a']) // folded into the coalesced one
    expect(calls.shows.at(-1)!.tag).toBe(COALESCED_TAG)
  })

  it('S-76: a shrinking group retires the stale coalesced alert', async () => {
    const { deps, calls } = fakeDeps('granted')
    const n = createNotifier(deps)
    await n.onSessions([session('a', 'waiting'), session('b', 'waiting')]) // coalesced ×2
    await n.onSessions([session('a', 'running'), session('b', 'waiting')]) // only b left
    // the "2 sessions" alert is gone; the survivor gets its own back
    expect(calls.closed).toContain(COALESCED_TAG)
    expect(calls.shows.at(-1)).toMatchObject({ tag: 'session:b', body: 'Claude Code · alpha is waiting for input' })
    await n.onSessions([session('a', 'running'), session('b', 'running')]) // all resolved
    expect(calls.closed.at(-1)).toBe('session:b') // nothing lingers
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
    expect(calls.shows.map(s => s.body)).toEqual(['Claude Code · alpha is waiting for input'])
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

  it('S-8/S-76: edges arriving while the ask is pending coalesce, not drop', async () => {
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
    // both continuations see 2 waiting → both coalesce under ONE tag, so the
    // user ends up with a single visible notification, not two
    expect(calls.shows.length).toBeGreaterThanOrEqual(1)
    for (const s of calls.shows) {
      expect(s).toMatchObject({ body: '2 sessions are waiting for input', tag: COALESCED_TAG })
    }
  })
})
