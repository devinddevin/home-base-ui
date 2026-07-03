import type { ProjectRoot, SessionInfo, SpawnKind } from './api.js'

/** S-11: the persisted arrangement — tab descriptors (sessions by what they
 * ran and where, projects by identity), which tabs sit in the right pane,
 * and which tab was active. Stored via PUT /api/prefs. */
export type TabDescriptor =
  | { kind: 'session'; spawnKind: SpawnKind; cwd: string }
  | { kind: 'project'; name: string; root: ProjectRoot; path: string }

export interface StageLayout {
  tabs: TabDescriptor[]
  right: number[]
  active: number | null
}

/** S-7: what a restored tab becomes — a live session reclaimed by kind+cwd,
 * a project tab, or a confirm-to-respawn placeholder for a dead session.
 * Placeholders never spawn anything by themselves. */
export type RestoredTab =
  | { kind: 'session'; id: string }
  | { kind: 'project'; name: string; root: ProjectRoot; path: string }
  | { kind: 'placeholder'; spawnKind: SpawnKind; cwd: string }

export interface RestoredLayout {
  tabs: RestoredTab[]
  right: number[]
  active: number | null
}

export function reconcileLayout(layout: StageLayout, live: SessionInfo[]): RestoredLayout {
  const unclaimed = live.filter(s => s.status !== 'exited')
  const tabs: RestoredTab[] = layout.tabs.map(d => {
    if (d.kind === 'project') return d
    const i = unclaimed.findIndex(s => s.kind === d.spawnKind && s.cwd === d.cwd)
    if (i === -1) return { kind: 'placeholder', spawnKind: d.spawnKind, cwd: d.cwd }
    const [claimed] = unclaimed.splice(i, 1)
    return { kind: 'session', id: claimed!.id }
  })
  return {
    tabs,
    right: layout.right.filter(i => Number.isInteger(i) && i >= 0 && i < tabs.length),
    active: layout.active !== null && Number.isInteger(layout.active)
      && layout.active >= 0 && layout.active < tabs.length ? layout.active : null,
  }
}
