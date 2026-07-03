import type { ProjectHome, ProjectInfo, ProjectRoot, SessionInfo, SpawnKind } from '../../server/types.js'

export type {
  ArtifactsInfo, ArtifactState, CiState, CommitRef, IssueRef,
  Phase, ProjectHome, ProjectInfo, ProjectIssues, ProjectRoot,
  SessionInfo, SessionStatus, SpawnKind, StageLayout, StoryRef, TabDescriptor,
} from '../../server/types.js'
export { PHASES } from '../../server/types.js'

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json() as Promise<T>
}

export const getProjects = () => get<ProjectInfo[]>('/api/projects')
export const getSessions = () => get<SessionInfo[]>('/api/sessions')
export const getGhStatus = () => get<{ connected: boolean }>('/api/gh')
// root disambiguates ~/projects/home-base from ~/home-base (names collide)
export const getProjectHome = (name: string, root: ProjectRoot) =>
  get<ProjectHome>(`/api/projects/${encodeURIComponent(name)}?root=${root}`)

export type PrefsDoc = Record<string, unknown>
export const getPrefs = () => get<PrefsDoc>('/api/prefs')
export async function putPrefs(doc: PrefsDoc): Promise<void> {
  const res = await fetch('/api/prefs', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(doc),
  })
  if (!res.ok) throw new Error(`prefs: ${res.status}`)
}

export async function spawnSession(kind: SpawnKind, cwd?: string): Promise<SessionInfo> {
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, cwd }),
  })
  if (!res.ok) throw new Error((await res.json()).error ?? `spawn: ${res.status}`)
  return res.json() as Promise<SessionInfo>
}
