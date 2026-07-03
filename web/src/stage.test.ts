// S-11: the stage's tab/pane state machine — one reducer owns the
// invariants (focus follows panes, right-pane membership, close/replace).
// S-67: strip-internal drag reorder persists through the saved layout.
// S-68: closing the focused tab hands focus to its pane neighbor.
import { describe, expect, it } from 'vitest'
import { serializeLayout } from './layout.js'
import { OVERVIEW, stageReducer, type StageState, type Tab } from './stage.js'

const tab = (id: string): Tab => ({ kind: 'session', id, title: id })

const state = (over: Partial<StageState> = {}): StageState => ({
  tabs: [tab('a'), tab('b'), tab('c')],
  rightIds: ['c'],
  activeLeft: 'a',
  activeRight: 'c',
  activeTab: 'a',
  ...over,
})

describe('S-11: stage reducer invariants', () => {
  it('S-11: focus routes to the tab\'s own pane', () => {
    const s1 = stageReducer(state(), { type: 'focus', id: 'c' })
    expect(s1).toMatchObject({ activeTab: 'c', activeRight: 'c', activeLeft: 'a' })
    const s2 = stageReducer(s1, { type: 'focus', id: 'b' })
    expect(s2).toMatchObject({ activeTab: 'b', activeLeft: 'b', activeRight: 'c' })
  })

  it('S-11: open adds once and focuses; reopening just focuses', () => {
    const s1 = stageReducer(state(), { type: 'open', tab: tab('d') })
    expect(s1.tabs.map(t => t.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(s1.activeTab).toBe('d')
    const s2 = stageReducer(s1, { type: 'open', tab: tab('d') })
    expect(s2.tabs.map(t => t.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('S-11: closing the focused right tab keeps focus in the right pane', () => {
    const s0 = state({ rightIds: ['b', 'c'], activeRight: 'c', activeTab: 'c' })
    const s1 = stageReducer(s0, { type: 'close', id: 'c' })
    expect(s1.rightIds).toEqual(['b'])
    expect(s1.activeRight).toBe('b')
    expect(s1.activeTab).toBe('b') // the standards-review consistency hole
  })

  it('S-11: closing the last right tab collapses the split and focuses left', () => {
    const s1 = stageReducer(state({ activeTab: 'c' }), { type: 'close', id: 'c' })
    expect(s1.rightIds).toEqual([])
    expect(s1.activeRight).toBeNull()
    expect(s1.activeTab).toBe(OVERVIEW)
  })

  it('S-68: closing the focused middle tab focuses its left neighbor in the pane', () => {
    // left pane order: a, b, d (c lives right) — close b → a
    const s0 = state({ tabs: [tab('a'), tab('b'), tab('c'), tab('d')], activeLeft: 'b', activeTab: 'b' })
    const s1 = stageReducer(s0, { type: 'close', id: 'b' })
    expect(s1).toMatchObject({ activeLeft: 'a', activeTab: 'a', activeRight: 'c' })
  })

  it('S-68: closing the focused FIRST tab focuses the next one, not Overview', () => {
    const s1 = stageReducer(state(), { type: 'close', id: 'a' })
    expect(s1).toMatchObject({ activeLeft: 'b', activeTab: 'b', activeRight: 'c' })
  })

  it('S-68: Overview gains focus only when the left pane empties', () => {
    const s0 = state({ tabs: [tab('a'), tab('c')] })
    const s1 = stageReducer(s0, { type: 'close', id: 'a' })
    expect(s1).toMatchObject({ activeLeft: OVERVIEW, activeTab: OVERVIEW, activeRight: 'c' })
  })

  it('S-68: a non-focused pane keeps neighbor bookkeeping when its visible tab closes', () => {
    // right pane shows c but focus sits left on a — closing c must fix
    // activeRight to c's neighbor without stealing focus
    const s0 = state({ rightIds: ['b', 'c'], activeRight: 'c', activeTab: 'a' })
    const s1 = stageReducer(s0, { type: 'close', id: 'c' })
    expect(s1).toMatchObject({ activeRight: 'b', activeTab: 'a', activeLeft: 'a' })
  })

  it('S-68: closing a focused right tab focuses its left neighbor in the right pane', () => {
    // right pane order: b, c, d — close d → c (not "last in list" heuristics)
    const s0 = state({
      tabs: [tab('a'), tab('b'), tab('c'), tab('d')],
      rightIds: ['b', 'c', 'd'], activeRight: 'd', activeTab: 'd',
    })
    const s1 = stageReducer(s0, { type: 'close', id: 'd' })
    expect(s1).toMatchObject({ activeRight: 'c', activeTab: 'c' })
  })

  it('S-11: splitRight moves a left tab right; unsplit brings it back focused', () => {
    const s1 = stageReducer(state(), { type: 'splitRight', id: 'b' })
    expect(s1.rightIds).toEqual(['c', 'b'])
    expect(s1).toMatchObject({ activeRight: 'b', activeTab: 'b' })
    const s2 = stageReducer(s1, { type: 'unsplit', id: 'b' })
    expect(s2.rightIds).toEqual(['c'])
    expect(s2).toMatchObject({ activeLeft: 'b', activeTab: 'b', activeRight: 'c' })
  })

  it('S-11: overview can never be split right', () => {
    const s1 = stageReducer(state(), { type: 'splitRight', id: OVERVIEW })
    expect(s1.rightIds).toEqual(['c'])
  })

  it('S-7: replace swaps a placeholder for its respawned session in place', () => {
    const s0 = state({
      tabs: [tab('a'), { kind: 'placeholder', id: 'ph:0', title: 'bash', spawnKind: 'bash', cwd: '/x' }],
      rightIds: ['ph:0'], activeRight: 'ph:0', activeTab: 'ph:0',
    })
    const s1 = stageReducer(s0, { type: 'replace', oldId: 'ph:0', tab: tab('s9') })
    expect(s1.tabs.map(t => t.id)).toEqual(['a', 's9'])
    expect(s1.rightIds).toEqual(['s9'])
    expect(s1).toMatchObject({ activeRight: 's9', activeTab: 's9' })
  })

  it('S-11: restore brings back BOTH panes\' visible tabs, not just the focus', () => {
    const s1 = stageReducer(state(), {
      type: 'restore',
      tabs: [tab('a'), tab('b'), tab('c')],
      rightIds: ['c'],
      active: 'c',
      activeLeft: 'b',
      activeRight: 'c',
    })
    expect(s1).toMatchObject({ activeTab: 'c', activeRight: 'c', activeLeft: 'b' })
  })

  it('S-67: reorder moves a tab before the target and touches nothing else', () => {
    const s1 = stageReducer(state(), { type: 'reorder', id: 'b', beforeId: 'a' })
    expect(s1.tabs.map(t => t.id)).toEqual(['b', 'a', 'c'])
    expect(s1).toMatchObject({ rightIds: ['c'], activeLeft: 'a', activeRight: 'c', activeTab: 'a' })
  })

  it('S-67: reorder with beforeId null moves the tab to the end', () => {
    const s1 = stageReducer(state(), { type: 'reorder', id: 'a', beforeId: null })
    expect(s1.tabs.map(t => t.id)).toEqual(['b', 'c', 'a'])
  })

  it('S-67: reorder ignores unknown ids and self-drops', () => {
    expect(stageReducer(state(), { type: 'reorder', id: 'zz', beforeId: 'a' })).toEqual(state())
    expect(stageReducer(state(), { type: 'reorder', id: 'b', beforeId: 'zz' })).toEqual(state())
    expect(stageReducer(state(), { type: 'reorder', id: 'b', beforeId: 'b' })).toEqual(state())
  })

  it('S-67: a reorder round-trips through the saved layout in the new order', () => {
    const s1 = stageReducer(state(), { type: 'reorder', id: 'c', beforeId: 'a' })
    expect(s1.tabs.map(t => t.id)).toEqual(['c', 'a', 'b'])
    const layout = serializeLayout(
      s1.tabs.map(t => ({ id: t.id, descriptor: { kind: 'session' as const, spawnKind: 'bash' as const, cwd: `/p/${t.id}` } })),
      s1.rightIds, s1.activeTab, s1.activeLeft, s1.activeRight,
    )
    expect(layout.tabs.map(d => (d.kind === 'session' ? d.cwd : ''))).toEqual(['/p/c', '/p/a', '/p/b'])
    expect(layout.right).toEqual([0]) // c kept its pane, remapped to its new index
  })

  it('S-67: a reorder lands in the per-project sub-snapshot too', () => {
    // two tabs in the same project, one elsewhere — swap the pair, and the
    // project's own saved arrangement must carry the new order (S-11 restore
    // replays the sub-snapshot when the project is revisited)
    const s0 = state({ rightIds: [], activeRight: null })
    const s1 = stageReducer(s0, { type: 'reorder', id: 'c', beforeId: 'a' })
    const desc: Record<string, { spawnKind: 'bash' | 'claude'; cwd: string }> = {
      a: { spawnKind: 'bash', cwd: '/p/alpha' },
      b: { spawnKind: 'bash', cwd: '/p/beta' },
      c: { spawnKind: 'claude', cwd: '/p/alpha' },
    }
    const layout = serializeLayout(
      s1.tabs.map(t => ({ id: t.id, descriptor: { kind: 'session' as const, ...desc[t.id]! } })),
      s1.rightIds, s1.activeTab, s1.activeLeft, s1.activeRight,
    )
    // alpha's sub-snapshot lists c (claude) before a (bash) — the new order
    expect(layout.projects?.['/p/alpha']?.tabs.map(d => (d.kind === 'session' ? d.spawnKind : '')))
      .toEqual(['claude', 'bash'])
  })

  it('S-11: openMany appends missing tabs and surfaces the restored right tab', () => {
    const s1 = stageReducer(state(), {
      type: 'openMany',
      tabs: [tab('d'), tab('e')],
      rightIds: ['e'],
    })
    expect(s1.tabs.map(t => t.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(s1.rightIds).toEqual(['c', 'e'])
    // visiting a project must show ITS restored pane, not the previous one
    expect(s1.activeRight).toBe('e')
  })
})
