import type { ProjectRoot, SessionInfo, SpawnKind, StageLayout, TabDescriptor, TaskRef } from './api.js'

export type { StageLayout, TabDescriptor }

/** S-7: what a restored tab becomes — a live session reclaimed by kind+cwd,
 * a project tab, or a confirm-to-respawn placeholder for a dead session.
 * Placeholders never spawn anything by themselves. */
export type RestoredTab =
  | { kind: 'session'; id: string }
  | { kind: 'project'; name: string; root: ProjectRoot; path: string }
  | { kind: 'preview'; name: string; root: ProjectRoot; path: string; file: string }
  | { kind: 'placeholder'; spawnKind: SpawnKind; cwd: string; task?: TaskRef }

export interface RestoredLayout {
  tabs: RestoredTab[]
  right: number[]
  active: number | null
  activeLeft: number | null
  activeRight: number | null
}

// no 'scaffold': scaffolds are one-shot (name+stack aren't persisted and the
// script can't run twice), so saved layouts drop them instead of restoring a
// placeholder whose respawn can only error (altitude finding)
const SPAWN_KINDS = ['bash', 'claude', 'task']
const ROOTS = ['home-base', 'projects']

const isTaskRef = (t: unknown): t is TaskRef => {
  if (typeof t !== 'object' || t === null) return false
  const o = t as Record<string, unknown>
  return typeof o.name === 'string' && typeof o.taskId === 'string' && ROOTS.includes(o.root as string)
}

const isDescriptor = (d: unknown): d is TabDescriptor => {
  if (typeof d !== 'object' || d === null) return false
  const o = d as Record<string, unknown>
  if (o.kind === 'session') {
    return SPAWN_KINDS.includes(o.spawnKind as string) && typeof o.cwd === 'string'
      && (o.task === undefined || isTaskRef(o.task))
  }
  if (o.kind === 'project' || o.kind === 'preview') {
    return typeof o.name === 'string' && typeof o.path === 'string' && ROOTS.includes(o.root as string)
      && (o.kind === 'project' || typeof o.file === 'string')
  }
  return false
}

const cleanIndexes = (raw: unknown, max: number): number[] => {
  const seen = new Set<number>()
  const out: number[] = []
  for (const n of Array.isArray(raw) ? raw : []) {
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < max && !seen.has(n)) {
      seen.add(n)
      out.push(n)
    }
  }
  return out
}

/** S-11: the prefs store accepts any JSON object, so restore must survive
 * whatever comes back — missing fields, junk descriptors, bad indexes.
 * Null = no usable layout at all. */
export function sanitizeLayout(raw: unknown): StageLayout | null {
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.tabs)) return null
  const tabs = o.tabs.filter(isDescriptor)
  const projects: NonNullable<StageLayout['projects']> = {}
  if (typeof o.projects === 'object' && o.projects !== null && !Array.isArray(o.projects)) {
    for (const [path, sub] of Object.entries(o.projects as Record<string, unknown>)) {
      if (typeof sub !== 'object' || sub === null || !Array.isArray((sub as Record<string, unknown>).tabs)) continue
      const subTabs = ((sub as Record<string, unknown>).tabs as unknown[]).filter(isDescriptor)
      projects[path] = { tabs: subTabs, right: cleanIndexes((sub as Record<string, unknown>).right, subTabs.length) }
    }
  }
  const clampIdx = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < tabs.length ? v : null
  return {
    tabs,
    right: cleanIndexes(o.right, tabs.length),
    active: clampIdx(o.active),
    activeLeft: clampIdx(o.activeLeft),
    activeRight: clampIdx(o.activeRight),
    // S-80: the divider ratio survives the round-trip, clamped to sane bounds
    splitRatio: typeof o.splitRatio === 'number' && Number.isFinite(o.splitRatio)
      ? Math.min(0.8, Math.max(0.2, o.splitRatio))
      : undefined,
    projects,
  }
}

export function reconcileLayout(layout: StageLayout, live: SessionInfo[]): RestoredLayout {
  const unclaimed = live.filter(s => s.status !== 'exited')
  const tabs: RestoredTab[] = layout.tabs.map(d => {
    if (d.kind !== 'session') return d
    const i = unclaimed.findIndex(s => s.kind === d.spawnKind && s.cwd === d.cwd)
    if (i === -1) return { kind: 'placeholder', spawnKind: d.spawnKind, cwd: d.cwd, task: d.task }
    const [claimed] = unclaimed.splice(i, 1)
    return { kind: 'session', id: claimed!.id }
  })
  const clampIdx = (v: number | null | undefined) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < tabs.length ? v : null
  return {
    tabs,
    right: cleanIndexes(layout.right, tabs.length),
    active: clampIdx(layout.active),
    activeLeft: clampIdx(layout.activeLeft),
    activeRight: clampIdx(layout.activeRight),
  }
}

const projectKey = (d: TabDescriptor) => (d.kind === 'session' ? d.cwd : d.path)

/** Field-wise identity — JSON key order in a stored prefs file is not
 * semantic, so stringify comparison would create false placeholders. */
const sameDescriptor = (a: TabDescriptor, b: TabDescriptor): boolean => {
  if (a.kind === 'session' && b.kind === 'session') {
    return a.spawnKind === b.spawnKind && a.cwd === b.cwd
      && (a.task?.taskId ?? null) === (b.task?.taskId ?? null)
  }
  if (a.kind === 'project' && b.kind === 'project') {
    return a.name === b.name && a.root === b.root && a.path === b.path
  }
  if (a.kind === 'preview' && b.kind === 'preview') {
    return a.path === b.path && a.file === b.file
  }
  return false
}

/** S-11: serialize the open arrangement — the global stage, plus a snapshot
 * of each project's own sub-arrangement ("persists per project"). Entries
 * with a null descriptor (untranslatable tabs) are dropped. */
export function serializeLayout(
  entries: Array<{ id: string; descriptor: TabDescriptor | null }>,
  rightIds: string[],
  activeId: string,
  activeLeftId?: string | null,
  activeRightId?: string | null,
): StageLayout {
  const tabs: TabDescriptor[] = []
  const idxOf = new Map<string, number>()
  for (const e of entries) {
    if (!e.descriptor) continue
    idxOf.set(e.id, tabs.length)
    tabs.push(e.descriptor)
  }
  const right = rightIds.map(id => idxOf.get(id)).filter((n): n is number => n !== undefined)
  const projects: NonNullable<StageLayout['projects']> = {}
  tabs.forEach((d, i) => {
    const key = projectKey(d)
    const sub = (projects[key] ??= { tabs: [], right: [] })
    if (right.includes(i)) sub.right.push(sub.tabs.length)
    sub.tabs.push(d)
  })
  return {
    tabs,
    right,
    active: idxOf.get(activeId) ?? null,
    activeLeft: activeLeftId != null ? idxOf.get(activeLeftId) ?? null : null,
    activeRight: activeRightId != null ? idxOf.get(activeRightId) ?? null : null,
    projects,
  }
}

/** S-11: revisiting a project reopens its saved sub-arrangement. Saved
 * descriptors already open are skipped (multiset — one open tab covers one
 * saved instance), live sessions belonging to open tabs are not reclaimed,
 * and dead sessions come back as placeholders (S-7 — no auto-run). */
export function restoreProjectTabs(
  saved: { tabs: TabDescriptor[]; right: number[] },
  openDescriptors: Array<TabDescriptor | null>,
  live: SessionInfo[],
): { tabs: RestoredTab[]; rightFlags: boolean[] } {
  const openLeft = openDescriptors.filter((d): d is TabDescriptor => d !== null)
  const claimedByOpen = openLeft.filter(d => d.kind === 'session')
  const unclaimed = live.filter(s => s.status !== 'exited').filter(s => {
    const i = claimedByOpen.findIndex(d => d.kind === 'session' && d.spawnKind === s.kind && d.cwd === s.cwd)
    if (i === -1) return true
    claimedByOpen.splice(i, 1)
    return false
  })
  const tabs: RestoredTab[] = []
  const rightFlags: boolean[] = []
  saved.tabs.forEach((d, i) => {
    const openIdx = openLeft.findIndex(o => sameDescriptor(o, d))
    if (openIdx !== -1) {
      openLeft.splice(openIdx, 1) // already open — one open tab covers one saved instance
      return
    }
    let restored: RestoredTab
    if (d.kind !== 'session') restored = d
    else {
      const j = unclaimed.findIndex(s => s.kind === d.spawnKind && s.cwd === d.cwd)
      if (j === -1) restored = { kind: 'placeholder', spawnKind: d.spawnKind, cwd: d.cwd, task: d.task }
      else {
        const [claimed] = unclaimed.splice(j, 1)
        restored = { kind: 'session', id: claimed!.id }
      }
    }
    tabs.push(restored)
    rightFlags.push(saved.right.includes(i))
  })
  return { tabs, rightFlags }
}
