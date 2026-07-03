/** Versioned JSON shapes for the public API surface (architecture.md: Boundaries). */

/** Tracked pipeline in order — the one source of phase-order knowledge. */
export const PHASES = ['idea', 'design', 'spec', 'plan', 'execute', 'verify'] as const

export type Phase = typeof PHASES[number] | 'untracked'

export type SpawnKind = 'bash' | 'claude' | 'task' | 'scaffold'

/** S-16: the scaffold wire contract — the form and the server must agree on
 * stacks and the name rule, so both live here. */
export const STACKS = ['node-ts', 'python', 'rust', 'generic'] as const
export const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,49}$/

export type SessionStatus = 'running' | 'waiting' | 'idle' | 'exited'

/** S-7/S-13: a task session's origin. A dead task placeholder can't respawn
 * through POST /api/sessions (no command is persisted, and the route rejects
 * task kinds) — respawn re-runs it via the tasks API using this ref. */
export interface TaskRef { name: string; root: ProjectRoot; taskId: string }

/** S-11: one persisted tab — sessions by what they ran and where, projects
 * and spec previews by identity. Stored under the `layout` key of prefs. */
export type TabDescriptor =
  | { kind: 'session'; spawnKind: SpawnKind; cwd: string; task?: TaskRef }
  | { kind: 'project'; name: string; root: ProjectRoot; path: string }
  | { kind: 'preview'; name: string; root: ProjectRoot; path: string; file: string }

/** S-11: the stage arrangement — descriptors, right-pane membership by
 * index, and the active tab. `projects` snapshots each project's own
 * sub-arrangement so revisiting a project restores it (S-11 "per project"). */
export interface StageLayout {
  tabs: TabDescriptor[]
  right: number[]
  active: number | null
  /** each pane's visible tab — restore must not lose the non-focused pane */
  activeLeft?: number | null
  activeRight?: number | null
  /** S-80: left pane's share of the split, 0.2..0.8 (absent = 0.5) */
  splitRatio?: number
  projects?: Record<string, { tabs: TabDescriptor[]; right: number[] }>
}

/** S-14/S-15: a theme — the OLD cockpit's on-disk shape, unchanged, so
 * custom themes it saved keep working. 14 ui keys + a terminal palette. */
export interface Theme {
  name: string
  ui: {
    bg0: string; bg1: string; bg2: string; border: string
    text: string; textDim: string
    accent: string; accentContrast: string
    success: string; warning: string; danger: string
    radius: string; fontUi: string; fontMono: string
  }
  terminal: { background: string; foreground: string; cursor: string; ansi: string[] }
}

export interface SessionInfo {
  id: string
  kind: SpawnKind
  cwd: string
  status: SessionStatus
  /** S-73: OSC 0/2 title the running program set (null until it does) */
  title?: string | null
  /** S-72: manual rename — wins over everything for the session's lifetime */
  name?: string | null
  /** S-74: last pty output, ms epoch, broadcast throttled (null = never) */
  lastOutputAt?: number | null
}

export type ArtifactState = 'filled' | 'template' | 'missing'

export interface StoryRef { id: string; title: string }

/** Per-artifact specs/ status for the homepage pipeline (S-4). */
export interface ArtifactsInfo {
  prd: ArtifactState
  architecture: ArtifactState
  /** filled = ≥1 real S-n / T-n; template = file exists with none yet. */
  spec: ArtifactState
  stories: ArtifactState
  specCount: number
  /** First unchecked real story; null when none remain. */
  nextStory: StoryRef | null
}

export type CiState = 'pass' | 'fail' | 'pending'

export interface IssueRef { number: number; title: string }

/** curated = the ready-for-* triage labels picked the list; false = fallback
 * to newest open issues (project doesn't label readiness). */
export interface ProjectIssues { curated: boolean; list: IssueRef[] }

export interface CommitRef { hash: string; subject: string; age: string }

/** S-13: one runnable task — guardrails.json command or package.json script. */
export interface TaskDef {
  id: string
  title: string
  command: string
  source: 'guardrails' | 'npm'
}

/** S-13: outcome of the task's most recent run (in-memory). */
export interface TaskResult {
  exitCode: number | null
  durationMs: number
  at: number
}

/** Everything the project-homepage tab renders in one response (S-4, S-21). */
export interface ProjectHome {
  project: ProjectInfo
  /** null = untracked, no specs/ directory (S-21). */
  artifacts: ArtifactsInfo | null
  /** null = unknown — gh down, no remote, or no statuses reported yet. */
  ci: CiState | null
  /** null = gh could not answer (S-20); empty list = it answered "none". */
  issues: ProjectIssues | null
  commits: CommitRef[]
}

/** Which scanned root a project lives under — names are only unique per root
 * (`~/projects/home-base` may coexist with `~/home-base`). */
export type ProjectRoot = 'home-base' | 'projects'

export interface ProjectInfo {
  name: string
  path: string
  root: ProjectRoot
  branch: string | null
  dirty: boolean
  ahead: number | null
  lastCommitAge: string | null
  openIssues: number | null
  phase: Phase
  /** Real T-n progress from stories.md; null when the project has none. */
  storiesDone: number | null
  storiesTotal: number | null
}
