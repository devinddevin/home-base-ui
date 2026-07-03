// S-7: a saved layout restores after a server restart with dead sessions as
// confirm-to-respawn placeholders — nothing auto-runs. S-11: the arrangement
// round-trips through descriptors, persists per project, and no stored
// document may crash the restore path.
import { describe, expect, it } from 'vitest'
import type { SessionInfo, TabDescriptor } from './api.js'
import {
  reconcileLayout, restoreProjectTabs, sanitizeLayout, serializeLayout,
  type StageLayout,
} from './layout.js'

const live = (id: string, cwd: string, kind: SessionInfo['kind'] = 'bash'): SessionInfo =>
  ({ id, kind, cwd, status: 'running' })

const sess = (cwd: string, spawnKind: 'bash' | 'claude' = 'bash'): TabDescriptor =>
  ({ kind: 'session', spawnKind, cwd })
const proj = (name: string): TabDescriptor =>
  ({ kind: 'project', name, root: 'projects', path: `/p/${name}` })

const layout: StageLayout = {
  tabs: [sess('/p/alpha'), proj('alpha'), sess('/p/beta', 'claude')],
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
    const twice: StageLayout = { tabs: [sess('/p/alpha'), sess('/p/alpha')], right: [], active: null }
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

  it('S-7/S-13: a dead task session keeps its origin ref on the placeholder (judge finding)', () => {
    // without the ref, respawn would post kind:"task" to /api/sessions —
    // which has no command to run and rejects it
    const task = { name: 'alpha', root: 'projects' as const, taskId: 'guardrails:ok' }
    const withTask: StageLayout = {
      tabs: [{ kind: 'session', spawnKind: 'task', cwd: '/p/alpha', task }], right: [], active: null,
    }
    const r = reconcileLayout(withTask, [])
    expect(r.tabs[0]).toEqual({ kind: 'placeholder', spawnKind: 'task', cwd: '/p/alpha', task })
  })
})

describe('S-11: sanitizeLayout — no stored prefs document may crash restore', () => {
  it('S-11: a layout missing right/active still restores (judge finding)', () => {
    expect(sanitizeLayout({ tabs: [] })).toEqual({
      tabs: [], right: [], active: null, activeLeft: null, activeRight: null, projects: {},
    })
  })

  it('S-11: pane actives are clamped like the focus index', () => {
    const s = sanitizeLayout({ tabs: [sess('/p/a')], right: [], active: 0, activeLeft: 9, activeRight: 0 })
    expect(s?.activeLeft).toBeNull()
    expect(s?.activeRight).toBe(0)
  })

  it('S-11: junk descriptors, duplicate/non-numeric right entries are dropped', () => {
    const s = sanitizeLayout({
      tabs: [sess('/p/a'), { kind: 'nope' }, 42, proj('b'), { kind: 'session' }],
      right: [1, 1, '2', -1, 0],
      active: 'x',
      projects: 'garbage',
    })
    expect(s?.tabs).toEqual([sess('/p/a'), proj('b')])
    expect(s?.right).toEqual([1, 0])
    expect(s?.active).toBeNull()
    expect(s?.projects).toEqual({})
  })

  it('S-7/S-16: scaffold descriptors are dropped — one-shot, never respawnable', () => {
    const s = sanitizeLayout({
      tabs: [{ kind: 'session', spawnKind: 'scaffold', cwd: '/p/a' }, sess('/p/a')],
      right: [], active: null,
    })
    expect(s?.tabs).toEqual([sess('/p/a')])
  })

  it('S-7/S-13: task refs round-trip through sanitize; malformed ones drop the tab', () => {
    const task = { name: 'a', root: 'projects', taskId: 'npm:test' }
    const s = sanitizeLayout({
      tabs: [
        { kind: 'session', spawnKind: 'task', cwd: '/p/a', task },
        { kind: 'session', spawnKind: 'task', cwd: '/p/a', task: { name: 1 } },
      ],
      right: [], active: null,
    })
    expect(s?.tabs).toEqual([{ kind: 'session', spawnKind: 'task', cwd: '/p/a', task }])
  })

  it('S-11: non-objects and missing tabs → null (nothing to restore)', () => {
    expect(sanitizeLayout(undefined)).toBeNull()
    expect(sanitizeLayout('x')).toBeNull()
    expect(sanitizeLayout({ right: [] })).toBeNull()
  })

  it('S-11: per-project sub-arrangements are sanitized the same way', () => {
    const s = sanitizeLayout({
      tabs: [], right: [], active: null,
      projects: { '/p/a': { tabs: [sess('/p/a'), null], right: ['x', 0] }, '/p/b': 'junk' },
    })
    expect(s?.projects).toEqual({ '/p/a': { tabs: [sess('/p/a')], right: [0] } })
  })
})

describe('S-11: serializeLayout — descriptors, split, active, per-project snapshots', () => {
  const entries = [
    { id: 't1', descriptor: sess('/p/alpha') },
    { id: 'proj:/p/alpha', descriptor: proj('alpha') },
    { id: 't2', descriptor: sess('/p/beta', 'claude') },
    { id: 'gone', descriptor: null }, // unknown session — dropped
  ]

  it('S-11: serializes open tabs, right membership, and the active index', () => {
    const l = serializeLayout(entries, ['t2'], 't1')
    expect(l.tabs).toEqual([sess('/p/alpha'), proj('alpha'), sess('/p/beta', 'claude')])
    expect(l.right).toEqual([2])
    expect(l.active).toBe(0)
  })

  it('S-11: snapshots each project\'s own sub-arrangement ("per project")', () => {
    const l = serializeLayout(entries, ['t2'], 'gone')
    expect(l.projects).toEqual({
      '/p/alpha': { tabs: [sess('/p/alpha'), proj('alpha')], right: [] },
      '/p/beta': { tabs: [sess('/p/beta', 'claude')], right: [0] },
    })
    expect(l.active).toBeNull()
  })

  it('S-11: each pane\'s visible tab persists — focusing right must not lose the left view', () => {
    // focused: right terminal; left pane was showing the project homepage
    const l = serializeLayout(entries, ['t2'], 't2', 'proj:/p/alpha', 't2')
    expect(l.active).toBe(2)
    expect(l.activeLeft).toBe(1)
    expect(l.activeRight).toBe(2)
    // overview (not an open tab) serializes as null
    expect(serializeLayout(entries, ['t2'], 't1', 'overview', null).activeLeft).toBeNull()
  })
})

describe('S-11/S-7: restoreProjectTabs — revisiting a project restores its arrangement', () => {
  const saved = { tabs: [sess('/p/alpha'), proj('alpha'), sess('/p/alpha', 'claude')], right: [2] }

  it('S-11: opens the saved tabs, claiming live sessions, split membership kept', () => {
    const r = restoreProjectTabs(saved, [], [live('s1', '/p/alpha')])
    expect(r.tabs).toEqual([
      { kind: 'session', id: 's1' },
      { kind: 'project', name: 'alpha', root: 'projects', path: '/p/alpha' },
      { kind: 'placeholder', spawnKind: 'claude', cwd: '/p/alpha' }, // S-7: no auto-run
    ])
    expect(r.rightFlags).toEqual([false, false, true])
  })

  it('S-11: descriptors already open are not duplicated', () => {
    const r = restoreProjectTabs(saved, [proj('alpha'), sess('/p/alpha')], [])
    expect(r.tabs).toEqual([{ kind: 'placeholder', spawnKind: 'claude', cwd: '/p/alpha' }])
  })

  it('S-11: descriptor identity ignores JSON key order (judge finding)', () => {
    const reordered = JSON.parse('{"cwd":"/p/alpha","spawnKind":"bash","kind":"session"}')
    const r = restoreProjectTabs(
      { tabs: [reordered], right: [] },
      [sess('/p/alpha')], // same session, canonical key order
      [live('s1', '/p/alpha')],
    )
    expect(r.tabs).toEqual([]) // already open — no false placeholder
  })

  it('S-11: sessions already claimed by open tabs are not reclaimed', () => {
    const r = restoreProjectTabs(saved, [sess('/p/alpha')], [live('s1', '/p/alpha')])
    // the saved bash tab is already open; s1 belongs to it — nothing else may claim s1
    expect(r.tabs).toEqual([
      { kind: 'project', name: 'alpha', root: 'projects', path: '/p/alpha' },
      { kind: 'placeholder', spawnKind: 'claude', cwd: '/p/alpha' },
    ])
  })
})

describe('S-80: the split ratio persists in the saved layout', () => {
  it('S-80: a stored ratio survives sanitize; junk and out-of-range clamp', () => {
    const base = { tabs: [], right: [], active: null }
    expect(sanitizeLayout({ ...base, splitRatio: 0.35 })?.splitRatio).toBe(0.35)
    expect(sanitizeLayout({ ...base, splitRatio: 0.05 })?.splitRatio).toBe(0.2)
    expect(sanitizeLayout({ ...base, splitRatio: 7 })?.splitRatio).toBe(0.8)
    expect(sanitizeLayout({ ...base, splitRatio: 'wide' })?.splitRatio).toBeUndefined()
    expect(sanitizeLayout(base)?.splitRatio).toBeUndefined()
  })
})
