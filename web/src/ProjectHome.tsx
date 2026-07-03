import { useEffect, useState, type ReactNode } from 'react'
import {
  getProjectHome, getTasks, PHASES, runTask,
  type ArtifactState, type CiState, type Phase, type ProjectHome as Home,
  type ProjectRoot, type SessionInfo, type SpawnKind, type TaskRef, type TaskWithRun,
} from './api.js'
import { ageOf } from './format.js'
import { Icon } from './icons.js'
import { nextActionFor } from './nextAction.js'
import { Skeleton, useDelayedFlag } from './skeleton.js'
import { pushToast } from './toasts.js'
import { phaseIndex, ProjectMeta } from './ProjectBits.js'
import { Chip, type ChipTone } from './ui.js'
import { usePoll } from './usePoll.js'

interface Props {
  name: string
  root: ProjectRoot
  ghConnected: boolean
  /** polling (tasks) runs only for the visible pane tab */
  active: boolean
  onSpawn: (kind: SpawnKind, cwd: string) => void
  /** S-12: open this project's specs/<file> preview tab */
  onOpenPreview: (file: string) => void
  /** S-86: register the spawned task session (meta for S-7 respawn and the
   * View-log toast) — focus stays on the homepage, no tab opens */
  onTaskStarted: (s: SessionInfo, task: TaskRef) => void
  /** S-86: the failure toast's View-log opens the task session tab */
  onViewLog: (sessionId: string) => void
}

const TASKS_REFRESH_MS = 2000 // a run just finished? the list catches up fast

/** S-13/S-86: runnable tasks with last exit code, duration, and recency.
 * Running keeps focus HERE — only the row goes pending; failures toast with
 * a View-log action. S-90: sources are labeled, npm collapsed by default. */
function TasksPanel({ name, root, active, onTaskStarted, onViewLog }: {
  name: string
  root: ProjectRoot
  active: boolean
  /** register the spawned session (meta for respawn/View-log) — no tab opens */
  onTaskStarted: (s: SessionInfo, task: TaskRef) => void
  onViewLog: (sessionId: string) => void
}) {
  const [tasks, setTasks] = useState<TaskWithRun[] | null>(null)
  // S-86/S-87: per-row pending — taskId → { startedAt, sessionId }
  const [pending, setPending] = useState<Map<string, { startedAt: number; sessionId: string }>>(new Map())

  usePoll(live =>
    getTasks(name, root).then(r => { if (live()) setTasks(r.tasks) }).catch(() => {}),
  TASKS_REFRESH_MS, active, [name, root])

  // S-86: a pending run resolves when a newer result lands; failures toast.
  // A row whose sessionId hasn't landed yet waits (a near-instant task can
  // exit before the POST response is processed — the [pending] dep re-runs
  // the sweep once the id arrives, so View-log never gets '')
  useEffect(() => {
    if (!tasks || pending.size === 0) return
    const next = new Map(pending)
    for (const t of tasks) {
      const run = next.get(t.id)
      if (!run || !run.sessionId || !t.lastRun || t.lastRun.at < run.startedAt) continue
      next.delete(t.id)
      if (t.lastRun.exitCode !== 0) {
        pushToast(`${t.title} failed${t.lastRun.exitCode === null ? ' (killed)' : ` (exit ${t.lastRun.exitCode})`}`, {
          action: { label: 'View log', run: () => onViewLog(run.sessionId) },
        })
      }
    }
    if (next.size !== pending.size) setPending(next)
  }, [tasks, pending])

  const showSkeleton = useDelayedFlag(tasks === null) // S-89
  if (!tasks) {
    return showSkeleton
      ? <div className="ph-col ph-tasks"><Skeleton style={{ height: 96 }} /></div>
      : null
  }
  if (tasks.length === 0) return null
  const run = async (taskId: string) => {
    setPending(prev => new Map(prev).set(taskId, { startedAt: Date.now(), sessionId: '' }))
    try {
      const s = await runTask(name, root, taskId)
      onTaskStarted(s, { name, root, taskId })
      // keep the ORIGINAL startedAt — re-stamping here would outrun a task
      // that already exited, sticking the row at "running…" (review finding)
      setPending(prev => {
        const cur = prev.get(taskId)
        return cur ? new Map(prev).set(taskId, { ...cur, sessionId: s.id }) : prev
      })
    } catch (e) {
      // a rejected run must say so — silently doing nothing looks like a
      // broken button (spec-review finding); failures toast (S-83)
      setPending(prev => { const next = new Map(prev); next.delete(taskId); return next })
      pushToast(`${taskId} failed to start: ${String(e)}`, {
        action: { label: 'Retry', run: () => void run(taskId) },
      })
    }
  }
  const row = (t: TaskWithRun) => (
    <div key={t.id} className="ph-row" data-task-id={t.id}>
      {/* S-87: single-fire — the row's button disarms while its run flies */}
      <button className="btn run" disabled={pending.has(t.id)} aria-label={`Run ${t.title}`}
        onClick={() => void run(t.id)}><Icon name="play" size={12} /></button>
      <span className="id">{t.title}</span>
      {pending.has(t.id) ? (
        <span className="exit pending">running…</span>
      ) : t.lastRun && (
        <span className={`exit ${t.lastRun.exitCode === 0 ? 'ok' : 'bad'}`}>
          {t.lastRun.exitCode === 0 ? '✓'
            : t.lastRun.exitCode === null ? '✗ killed' // signal, no exit code
            : `✗ ${t.lastRun.exitCode}`}
          {' · '}{(t.lastRun.durationMs / 1000).toFixed(1)}s
          {' · '}{ageOf(t.lastRun.at)}
        </span>
      )}
    </div>
  )
  const guardrails = tasks.filter(t => t.source === 'guardrails')
  const npm = tasks.filter(t => t.source === 'npm')
  return (
    <div className="ph-col ph-tasks">
      {/* S-90: labeled sources — answers "what are all these tasks?" */}
      {guardrails.length > 0 && <div className="k">Guardrails checks</div>}
      {guardrails.map(row)}
      {npm.length > 0 && (
        <details className="ph-npm">
          <summary className="k">npm scripts ({npm.length})</summary>
          {npm.map(row)}
        </details>
      )}
    </div>
  )
}

// S-4 per-artifact status: filled ✓, template-only …, missing — (still a row;
// suppressing "missing" would be indistinguishable from "no status").
// S-12: existing artifacts open in a preview tab on click.
const ARTIFACT_MARK: Record<ArtifactState, string> = { filled: '✓', template: '…', missing: '—' }
const artifactRow = (file: string, state: ArtifactState, onOpen: () => void) => {
  const clickable = state !== 'missing'
  return (
    <span
      key={file}
      className={`${state === 'filled' ? 'ok' : state === 'missing' ? 'muted' : ''}${clickable ? ' link' : ''}`}
      onClick={clickable ? onOpen : undefined}
    >
      {file} {ARTIFACT_MARK[state]}
    </span>
  )
}

/** S-4: per-phase artifact evidence inside each pipeline segment.
 * S-12: clicking an existing artifact opens its markdown preview. */
function artifactsFor(phase: Phase, h: Home, open: (file: string) => void): ReactNode[] {
  const a = h.artifacts
  if (!a) return []
  const { storiesDone: done, storiesTotal: total } = h.project
  switch (phase) {
    case 'idea': return [artifactRow('PRD.md', a.prd, () => open('PRD.md'))]
    case 'design': return [artifactRow('architecture.md', a.architecture, () => open('architecture.md'))]
    case 'spec': return a.specCount > 0
      ? [<span key="s" className="ok link" onClick={() => open('SPEC.md')}>{a.specCount} S-n ✓</span>]
      : [artifactRow('SPEC.md', a.spec, () => open('SPEC.md'))]
    case 'plan': return total != null
      ? [<span key="t" className="ok link" onClick={() => open('stories.md')}>{total} T-n ✓</span>]
      : [artifactRow('stories.md', a.stories, () => open('stories.md'))]
    case 'execute': return [
      a.nextStory ? <span key="n">{a.nextStory.id} next</span> : null,
      total != null ? <span key="p">{done}/{total} done</span> : null,
    ]
    case 'verify': return [
      total != null && done === total ? <span key="v" className="ok">stories {done}/{total} ✓</span> : null,
    ]
    default: return []
  }
}

// S-4 wants a CI chip; null state degrades to '—' like every gh signal (S-20)
const CI_CHIP: Record<CiState, { text: string; tone: ChipTone }> = {
  pass: { text: 'CI ✓', tone: 'ok' },
  fail: { text: 'CI ✗', tone: 'bad' },
  pending: { text: 'CI …', tone: 'neutral' },
}

export default function ProjectHome({ name, root, ghConnected, active, onSpawn, onOpenPreview, onTaskStarted, onViewLog }: Props) {
  const [home, setHome] = useState<Home | null>(null)
  const [error, setError] = useState<string | null>(null)
  const showSkeleton = useDelayedFlag(home === null && error === null) // S-89

  useEffect(() => {
    getProjectHome(name, root).then(setHome).catch(e => setError(String(e)))
  }, [name, root])

  if (error) return <div className="ph-wrap"><p className="err">{error}</p></div>
  if (!home) {
    // S-89: geometry-matched skeleton after the grace window; nothing before
    if (!showSkeleton) return <div className="ph-wrap" />
    return (
      <div className="ph-wrap">
        <div className="ph-hero"><Skeleton style={{ width: 220, height: 28 }} /></div>
        <div className="ph-pipe">
          {PHASES.map(ph => <Skeleton key={ph} style={{ height: 96, flex: 1 }} />)}
        </div>
        <div className="ph-next">
          <Skeleton style={{ height: 140, flex: 1 }} />
          <Skeleton style={{ height: 140, flex: 1 }} />
        </div>
      </div>
    )
  }

  const { project: p, artifacts, ci, issues, commits } = home
  const at = phaseIndex(p.phase)
  const action = nextActionFor(p.phase, artifacts?.nextStory ?? null)
  const ciChip: { text: string; tone: ChipTone } = ci ? CI_CHIP[ci] : { text: 'CI —', tone: 'neutral' }

  return (
    <div className="ph-wrap" data-phase={p.phase}>
      <div className="ph-hero">
        <span className="nm">{p.name}</span>
        <span className="mono ph-path">{p.path}</span>
        <div className="chips">
          <Chip className="mono"><ProjectMeta p={p} /></Chip>
          <Chip>issues {p.openIssues ?? '—'}</Chip>
          <Chip tone={ciChip.tone}>{ciChip.text}</Chip>
        </div>
      </div>

      {artifacts ? (
        <div className="ph-pipe">
          {PHASES.map((ph, i) => (
            <div key={ph} className={`ph-ph${i < at ? ' done' : i === at ? ' cur' : ''}`} data-ph={ph}>
              <span className="t">{i < at ? <span className="chk"><Icon name="check" size={10} /></span> : i === at ? <Icon name="play" size={10} /> : ''}{ph}</span>
              <div className="ph-art">
                {artifactsFor(ph, home, onOpenPreview)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        // S-21: no specs/ — homepage still works. S-90: the pipeline area
        // only STATES untracked; the one call-to-action lives in the
        // next-action panel below (it used to be duplicated here)
        <div className="ph-pipe">
          <div className="ph-ph cur ph-untracked">
            <span className="t">untracked</span>
            <div className="ph-art"><span>no specs/ directory yet — the next action below scaffolds it</span></div>
          </div>
        </div>
      )}

      <div className="ph-next">
        <div className="ph-cta">
          <div className="k">Next action</div>
          <div className="v">{action.label}</div>
          <button className="btn btn-primary b" onClick={() => onSpawn(action.kind, p.path)}>
            <Icon name="play" size={12} /> {action.button}
          </button>
          <button className="btn btn-ghost alt" onClick={() => onSpawn('bash', p.path)}>or: open terminal</button>
        </div>
        <div className="ph-col">
          {/* curated = ready-for-* triage labels; otherwise honest fallback title */}
          <div className="k">{issues?.curated ? 'Ready issues' : 'Open issues'}</div>
          {!ghConnected && <div className="ph-row muted">GitHub not connected</div>}
          {ghConnected && issues === null && <div className="ph-row muted">issues unavailable</div>}
          {issues !== null && issues.list.length === 0 && <div className="ph-row muted">none open</div>}
          {issues?.list.map(i => (
            <div key={i.number} className="ph-row"><span className="id">#{i.number}</span> {i.title}</div>
          ))}
        </div>
        <div className="ph-col">
          <div className="k">Recent commits</div>
          {commits.length === 0 && <div className="ph-row muted">no git history</div>}
          {commits.slice(0, 5).map(c => (
            <div key={c.hash} className="ph-row" title={c.hash}>
              <span className="id mono">{c.hash}</span> {c.subject} <span className="muted">· {c.age}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="ph-next">
        <TasksPanel name={name} root={root} active={active} onTaskStarted={onTaskStarted} onViewLog={onViewLog} />
      </div>
    </div>
  )
}
