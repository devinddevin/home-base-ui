/** Versioned JSON shapes for the public API surface (architecture.md: Boundaries). */

/** Tracked pipeline in order — the one source of phase-order knowledge. */
export const PHASES = ['idea', 'design', 'spec', 'plan', 'execute', 'verify'] as const

export type Phase = typeof PHASES[number] | 'untracked'

export type SpawnKind = 'bash' | 'claude' | 'task' | 'scaffold'

export type SessionStatus = 'running' | 'waiting' | 'idle' | 'exited'

export interface SessionInfo {
  id: string
  kind: SpawnKind
  cwd: string
  status: SessionStatus
}

export interface ProjectInfo {
  name: string
  path: string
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
