import type { ProjectInfo, SpawnKind } from './api.js'

/** Shared between the sidebar tree and the Overview cards. */
export const ProjectMeta = ({ p }: { p: ProjectInfo }) => (
  <>
    {p.branch ?? 'no git'}{p.dirty ? ' ●' : ''}{p.ahead ? ` · ${p.ahead}↑` : ''}
  </>
)

export const ProjectActions = ({ p, onSpawn }: { p: ProjectInfo; onSpawn: (kind: SpawnKind, cwd: string) => void }) => (
  <>
    <button onClick={() => onSpawn('claude', p.path)}>✦ Claude</button>
    <button onClick={() => onSpawn('bash', p.path)}>⬒ Shell</button>
  </>
)
