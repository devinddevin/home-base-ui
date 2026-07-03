import { PHASES, type Phase, type ProjectInfo, type SpawnKind } from './api.js'
import { Icon } from './icons.js'

/** One id per project-homepage tab — tree, tabs, and App must agree. */
export const projectTabId = (path: string) => `proj:${path}`

/** Position in the tracked pipeline; -1 = untracked (no segment lit). */
export const phaseIndex = (phase: Phase) =>
  phase === 'untracked' ? -1 : PHASES.indexOf(phase)

/** Shared between the sidebar tree and the Overview cards. */
export const ProjectMeta = ({ p }: { p: ProjectInfo }) => (
  <>
    {p.branch ?? 'no git'}{p.dirty && <> <span className="dot" data-status="dirty" /></>}{p.ahead ? ` · ${p.ahead}↑` : ''}
  </>
)

export const ProjectActions = ({ p, onSpawn }: { p: ProjectInfo; onSpawn: (kind: SpawnKind, cwd: string) => void }) => (
  <>
    <button className="btn" onClick={() => onSpawn('claude', p.path)}><Icon name="sparkle" size={12} /> Claude</button>
    <button className="btn" onClick={() => onSpawn('bash', p.path)}><Icon name="terminal" size={12} /> Shell</button>
  </>
)
