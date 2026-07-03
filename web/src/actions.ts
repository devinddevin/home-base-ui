import type { ProjectInfo, SessionInfo, SpawnKind } from './api.js'
import { labelFor } from './format.js'

/** S-10: one palette entry — Enter runs it. */
export interface PaletteAction {
  id: string
  title: string
  hint?: string
  /** S-81: the keyboard binding, shown on the row when the action has one. */
  binding?: string
  run: () => void
}

export interface ActionDeps {
  projects: ProjectInfo[]
  sessions: SessionInfo[]
  onSpawn: (kind: SpawnKind, cwd?: string) => void
  onOpenProject: (p: ProjectInfo) => void
  onOpenSession: (id: string) => void
}

type Contributor = (d: ActionDeps) => PaletteAction[]

/** S-10: later stories (spec preview, themes, new project) register their
 * actions here instead of patching the palette. Returns an unregister fn. */
const contributors: Contributor[] = []
export function contributeActions(c: Contributor): () => void {
  contributors.push(c)
  return () => {
    const i = contributors.indexOf(c)
    if (i >= 0) contributors.splice(i, 1)
  }
}

export function buildActions(d: ActionDeps): PaletteAction[] {
  const acts: PaletteAction[] = [
    { id: 'global:term', title: 'New terminal (~)', run: () => d.onSpawn('bash') },
  ]
  for (const p of d.projects) {
    acts.push(
      { id: `proj:${p.path}:open`, title: `${p.name} — open homepage`, hint: p.phase, run: () => d.onOpenProject(p) },
      { id: `proj:${p.path}:term`, title: `${p.name} — new terminal`, run: () => d.onSpawn('bash', p.path) },
      { id: `proj:${p.path}:claude`, title: `${p.name} — launch Claude`, run: () => d.onSpawn('claude', p.path) },
    )
  }
  for (const s of d.sessions) {
    if (s.status === 'exited') continue
    acts.push({
      id: `session:${s.id}`,
      title: `jump to ${labelFor(s)}`,
      hint: s.status,
      run: () => d.onOpenSession(s.id),
    })
  }
  return [...acts, ...contributors.flatMap(c => c(d))]
}
