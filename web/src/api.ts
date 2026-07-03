import type {
  ProjectHome, ProjectInfo, ProjectRoot, SessionInfo, SpawnKind, TaskDef, TaskResult, Theme,
} from '../../server/types.js'

export type {
  ArtifactsInfo, ArtifactState, CiState, CommitRef, IssueRef,
  Phase, ProjectHome, ProjectInfo, ProjectIssues, ProjectRoot,
  SessionInfo, SessionStatus, SpawnKind, StageLayout, StoryRef,
  TabDescriptor, TaskDef, TaskRef, TaskResult, Theme,
} from '../../server/types.js'
export { PHASES } from '../../server/types.js'

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json() as Promise<T>
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const doc = await res.json().catch(() => ({})) as { error?: string }
    throw new Error(doc.error ?? `${url}: ${res.status}`)
  }
  return res.json() as Promise<T>
}

export const getProjects = () => get<ProjectInfo[]>('/api/projects')
export const getSessions = () => get<SessionInfo[]>('/api/sessions')
export const getGhStatus = () => get<{ connected: boolean }>('/api/gh')
// root disambiguates ~/projects/home-base from ~/home-base (names collide)
export const getProjectHome = (name: string, root: ProjectRoot) =>
  get<ProjectHome>(`/api/projects/${encodeURIComponent(name)}?root=${root}`)

export type TaskWithRun = TaskDef & { lastRun: TaskResult | null }
export const getTasks = (name: string, root: ProjectRoot) =>
  get<{ tasks: TaskWithRun[] }>(`/api/tasks/${encodeURIComponent(name)}?root=${root}`)
export const runTask = (name: string, root: ProjectRoot, taskId: string) =>
  postJson<SessionInfo>(`/api/tasks/${encodeURIComponent(name)}/run?root=${root}`, { taskId })

export const getSpecFile = (name: string, root: ProjectRoot, file: string) =>
  get<{ content: string; mtime: number }>(
    `/api/projects/${encodeURIComponent(name)}/spec/${encodeURIComponent(file)}?root=${root}`)

// S-15: custom themes from the old cockpit's config dir, unchanged
export const getThemes = () => get<{ custom: Theme[] }>('/api/themes')
export async function putTheme(theme: Theme): Promise<void> {
  const res = await fetch('/api/themes', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ theme }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => ({})) as { error?: string }).error ?? `themes: ${res.status}`)
}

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

export const spawnSession = (kind: SpawnKind, cwd?: string) =>
  postJson<SessionInfo>('/api/sessions', { kind, cwd })

// S-16: scaffold sessions carry name+stack instead of cwd
export const scaffoldProject = (name: string, stack: string) =>
  postJson<SessionInfo>('/api/sessions', { kind: 'scaffold', name, stack })
