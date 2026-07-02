/** Versioned JSON shapes for the public API surface (architecture.md: Boundaries). */

export type Phase =
  | 'idea' | 'design' | 'spec' | 'plan' | 'execute' | 'verify' | 'untracked'

export interface ProjectInfo {
  name: string
  path: string
  branch: string | null
  dirty: boolean
  ahead: number | null
  lastCommitAge: string | null
  openIssues: number | null
  phase: Phase
}
