import type { ProjectRoot, SpawnKind, TaskRef } from './api.js'

export const OVERVIEW = 'overview'

export type Tab =
  | { kind: 'session'; id: string; title: string }
  | { kind: 'project'; id: string; name: string; root: ProjectRoot; path: string; title: string }
  // S-12: a specs/*.md markdown preview
  | { kind: 'preview'; id: string; name: string; root: ProjectRoot; path: string; file: string; title: string }
  // S-7: a saved session whose pty died with the server — confirm to respawn.
  // task placeholders carry their origin so respawn can re-run via the tasks API
  | { kind: 'placeholder'; id: string; title: string; spawnKind: SpawnKind; cwd: string; task?: TaskRef }

/** S-11: the stage is one or two panes. rightIds lists the tabs living in
 * the right pane; each pane shows its own active tab; activeTab is the
 * focused one (strip styling). This reducer is the single owner of those
 * invariants. */
export interface StageState {
  tabs: Tab[]
  rightIds: string[]
  activeLeft: string
  activeRight: string | null
  activeTab: string
}

export const initialStage: StageState = {
  tabs: [], rightIds: [], activeLeft: OVERVIEW, activeRight: null, activeTab: OVERVIEW,
}

export type StageAction =
  | {
      type: 'restore'; tabs: Tab[]; rightIds: string[]; active: string | null
      activeLeft?: string | null; activeRight?: string | null
    }
  | { type: 'focus'; id: string }
  | { type: 'open'; tab: Tab }
  | { type: 'openMany'; tabs: Tab[]; rightIds: string[] }
  | { type: 'replace'; oldId: string; tab: Tab }
  | { type: 'close'; id: string }
  // S-67: strip-internal drag reorder — move `id` before `beforeId` (null =
  // end). Pane membership and every active pointer stay put; the persisted
  // layout picks the new order up from `tabs` via serializeLayout.
  | { type: 'reorder'; id: string; beforeId: string | null }
  | { type: 'splitRight'; id: string }
  | { type: 'unsplit'; id: string }

const focus = (s: StageState, id: string): StageState =>
  s.rightIds.includes(id)
    ? { ...s, activeTab: id, activeRight: id }
    : { ...s, activeTab: id, activeLeft: id }

export function stageReducer(s: StageState, a: StageAction): StageState {
  switch (a.type) {
    case 'restore': {
      const rightIds = a.rightIds.filter(id => a.tabs.some(t => t.id === id))
      const has = (id: string | null | undefined) => id != null && a.tabs.some(t => t.id === id)
      const base: StageState = {
        tabs: a.tabs,
        // each pane's own visible tab restores — not just the focused one
        rightIds,
        activeLeft: has(a.activeLeft) && !rightIds.includes(a.activeLeft!) ? a.activeLeft! : OVERVIEW,
        activeRight: has(a.activeRight) && rightIds.includes(a.activeRight!)
          ? a.activeRight!
          : rightIds.at(-1) ?? null,
        activeTab: OVERVIEW,
      }
      return has(a.active) ? focus(base, a.active!) : base
    }
    case 'focus':
      return a.id === OVERVIEW ? { ...s, activeTab: OVERVIEW, activeLeft: OVERVIEW } : focus(s, a.id)
    case 'open':
      return focus(
        s.tabs.some(t => t.id === a.tab.id) ? s : { ...s, tabs: [...s.tabs, a.tab] },
        a.tab.id,
      )
    case 'openMany': {
      const fresh = a.tabs.filter(t => !s.tabs.some(x => x.id === t.id))
      const freshRight = a.rightIds.filter(id => fresh.some(t => t.id === id))
      return {
        ...s,
        tabs: [...s.tabs, ...fresh],
        rightIds: [...s.rightIds, ...freshRight],
        // the just-restored project's pane surfaces (S-11 "restores on visit")
        activeRight: freshRight.at(-1) ?? s.activeRight ?? null,
      }
    }
    case 'replace': {
      const next: StageState = {
        ...s,
        tabs: s.tabs.map(t => (t.id === a.oldId ? a.tab : t)),
        rightIds: s.rightIds.map(id => (id === a.oldId ? a.tab.id : id)),
        activeLeft: s.activeLeft === a.oldId ? a.tab.id : s.activeLeft,
        activeRight: s.activeRight === a.oldId ? a.tab.id : s.activeRight,
        activeTab: s.activeTab === a.oldId ? a.tab.id : s.activeTab,
      }
      return next
    }
    case 'close': {
      const wasRight = s.rightIds.includes(a.id)
      // S-68: the neighbor in the SAME pane, by pane order — the left
      // neighbor, or the next tab when the closed one was first. Overview
      // (or the collapsing split) takes over only when the pane empties.
      const pane = s.tabs.filter(t => s.rightIds.includes(t.id) === wasRight).map(t => t.id)
      const i = pane.indexOf(a.id)
      const neighbor = pane[i - 1] ?? pane[i + 1] ?? null
      const rightIds = s.rightIds.filter(id => id !== a.id)
      const activeRight = wasRight && s.activeRight === a.id ? neighbor : s.activeRight
      const activeLeft = !wasRight && s.activeLeft === a.id ? neighbor ?? OVERVIEW : s.activeLeft
      const activeTab = s.activeTab === a.id ? neighbor ?? OVERVIEW : s.activeTab
      return {
        ...s,
        tabs: s.tabs.filter(t => t.id !== a.id),
        rightIds,
        activeRight,
        activeLeft,
        activeTab,
      }
    }
    case 'reorder': {
      if (a.id === a.beforeId) return s
      const moving = s.tabs.find(t => t.id === a.id)
      if (!moving) return s
      const rest = s.tabs.filter(t => t.id !== a.id)
      const at = a.beforeId === null ? rest.length : rest.findIndex(t => t.id === a.beforeId)
      if (at === -1) return s
      return { ...s, tabs: [...rest.slice(0, at), moving, ...rest.slice(at)] }
    }
    case 'splitRight': {
      if (a.id === OVERVIEW || !s.tabs.some(t => t.id === a.id)) return s
      const rightIds = s.rightIds.includes(a.id) ? s.rightIds : [...s.rightIds, a.id]
      return {
        ...s,
        rightIds,
        activeRight: a.id,
        activeLeft: s.activeLeft === a.id ? OVERVIEW : s.activeLeft,
        activeTab: a.id,
      }
    }
    case 'unsplit': {
      const rightIds = s.rightIds.filter(id => id !== a.id)
      return {
        ...s,
        rightIds,
        activeRight: s.activeRight === a.id ? rightIds.at(-1) ?? null : s.activeRight,
        activeLeft: a.id,
        activeTab: a.id,
      }
    }
  }
}
