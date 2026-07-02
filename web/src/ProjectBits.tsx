import type { ProjectInfo, SpawnKind } from './api.js'

/** Shared between the sidebar tree and the interim Overview cards. */
export const ProjectMeta = ({ p, issues = false }: { p: ProjectInfo; issues?: boolean }) => (
  <>
    {p.branch ?? 'no git'}{p.dirty ? ' ●' : ''}{p.ahead ? ` · ${p.ahead}↑` : ''}
    {issues && (p.openIssues != null ? ` · ${p.openIssues} issues` : ' · —')}
  </>
)

export const ProjectActions = ({ p, onSpawn }: { p: ProjectInfo; onSpawn: (kind: SpawnKind, cwd: string) => void }) => (
  <>
    <button onClick={() => onSpawn('claude', p.path)}>✦ Claude</button>
    <button onClick={() => onSpawn('bash', p.path)}>⬒ Shell</button>
  </>
)
