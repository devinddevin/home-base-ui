import type {
  ProjectHome, ProjectInfo, ProjectRoot, SessionInfo, SpawnKind, TaskDef, TaskResult, Theme,
} from '../../server/types.js'

export type {
  ArtifactsInfo, ArtifactState, CiState, CommitRef, IssueRef,
  Phase, ProjectHome, ProjectInfo, ProjectIssues, ProjectRoot,
  SessionInfo, SessionStatus, SpawnKind, StageLayout, StoryRef,
  TabDescriptor, TaskDef, TaskRef, TaskResult, Theme,
} from '../../server/types.js'
export { PHASES, PROJECT_NAME_RE, STACKS } from '../../server/types.js'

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

// S-50: withIssues=false is the fast first paint (no gh calls server-side);
// callers follow up with the full scan to fill the issue chips
export const getProjects = (withIssues = true) =>
  get<ProjectInfo[]>(`/api/projects${withIssues ? '' : '?issues=0'}`)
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

// `since` short-circuits the poll: an unchanged file answers {mtime} only
export const getSpecFile = (name: string, root: ProjectRoot, file: string, since?: number) =>
  get<{ content?: string; mtime: number }>(
    `/api/projects/${encodeURIComponent(name)}/spec/${encodeURIComponent(file)}?root=${root}${since !== undefined ? `&since=${since}` : ''}`)

// S-15: custom themes from the old cockpit's config dir, unchanged; oldActive
// is the old cockpit's persisted selection (migrated when prefs has no theme)
export const getThemes = () => get<{ custom: Theme[]; oldActive: string | null }>('/api/themes')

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

const sessionUrl = (id: string) => `/api/sessions/${encodeURIComponent(id)}`

// S-70: kill — SIGHUP now, SIGKILL if it lingers; the session leaves the
// registry immediately. 404 (already gone) is success for the caller.
export async function killSession(id: string): Promise<void> {
  const res = await fetch(sessionUrl(id), { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw new Error(`kill: ${res.status}`)
}

// S-72: manual rename ('' clears it)
export async function renameSession(id: string, name: string): Promise<void> {
  const res = await fetch(sessionUrl(id), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!res.ok) throw new Error(`rename: ${res.status}`)
}

// S-71: clear the server-side scrollback (attached terminals reset via ws)
export const clearSession = (id: string) =>
  postJson<{ ok: true }>(`${sessionUrl(id)}/clear`, {})

// S-16: scaffold sessions carry name+stack instead of cwd
export const scaffoldProject = (name: string, stack: string) =>
  postJson<SessionInfo>('/api/sessions', { kind: 'scaffold', name, stack })
