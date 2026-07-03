// S-7: a saved layout restores after a server restart with dead sessions as
// confirm-to-respawn placeholders — nothing auto-runs. S-11: the arrangement
// (tabs + split) round-trips through the descriptor form.
import { describe, expect, it } from 'vitest'
import type { SessionInfo } from './api.js'
import { reconcileLayout, type StageLayout } from './layout.js'

const live = (id: string, cwd: string, kind: SessionInfo['kind'] = 'bash'): SessionInfo =>
  ({ id, kind, cwd, status: 'running' })

const layout: StageLayout = {
  tabs: [
    { kind: 'session', spawnKind: 'bash', cwd: '/p/alpha' },
    { kind: 'project', name: 'alpha', root: 'projects', path: '/p/alpha' },
    { kind: 'session', spawnKind: 'claude', cwd: '/p/beta' },
  ],
  right: [2],
  active: 0,
}

describe('S-7/S-11: reconcileLayout', () => {
  it('S-11: live sessions matching kind+cwd reclaim their tabs; split survives', () => {
    const r = reconcileLayout(layout, [live('s1', '/p/alpha'), live('s2', '/p/beta', 'claude')])
    expect(r.tabs).toEqual([
      { kind: 'session', id: 's1' },
      { kind: 'project', name: 'alpha', root: 'projects', path: '/p/alpha' },
      { kind: 'session', id: 's2' },
    ])
    expect(r.right).toEqual([2])
    expect(r.active).toBe(0)
  })

  it('S-7: dead sessions become placeholders — never respawned automatically', () => {
    const r = reconcileLayout(layout, [live('s1', '/p/alpha')])
    expect(r.tabs[2]).toEqual({ kind: 'placeholder', spawnKind: 'claude', cwd: '/p/beta' })
  })

  it('S-7: each live session is claimed at most once', () => {
    const twice: StageLayout = {
      tabs: [
        { kind: 'session', spawnKind: 'bash', cwd: '/p/alpha' },
        { kind: 'session', spawnKind: 'bash', cwd: '/p/alpha' },
      ],
      right: [],
      active: null,
    }
    const r = reconcileLayout(twice, [live('s1', '/p/alpha')])
    expect(r.tabs[0]).toEqual({ kind: 'session', id: 's1' })
    expect(r.tabs[1]).toEqual({ kind: 'placeholder', spawnKind: 'bash', cwd: '/p/alpha' })
  })

  it('S-11: out-of-range split indexes and active are dropped, not crashed', () => {
    const r = reconcileLayout({ ...layout, right: [2, 9], active: 7 }, [])
    expect(r.right).toEqual([2])
    expect(r.active).toBeNull()
  })

  it('S-11: exited sessions do not reclaim tabs', () => {
    const dead: SessionInfo = { ...live('s9', '/p/alpha'), status: 'exited' }
    const r = reconcileLayout(layout, [dead])
    expect(r.tabs[0]).toEqual({ kind: 'placeholder', spawnKind: 'bash', cwd: '/p/alpha' })
  })
})
