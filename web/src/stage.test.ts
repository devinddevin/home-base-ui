// S-11: the stage's tab/pane state machine — one reducer owns the
// invariants (focus follows panes, right-pane membership, close/replace).
import { describe, expect, it } from 'vitest'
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

  it('S-11: closing the focused left tab falls back to Overview', () => {
    const s1 = stageReducer(state(), { type: 'close', id: 'a' })
    expect(s1).toMatchObject({ activeLeft: OVERVIEW, activeTab: OVERVIEW, activeRight: 'c' })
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
