import { useState } from 'react'
import { PHASES, PROJECT_NAME_RE, STACKS, type ProjectInfo, type SessionInfo, type SpawnKind } from './api.js'
import { phaseIndex, ProjectActions, ProjectMeta } from './ProjectBits.js'
import { labelFor } from './format.js'
import { Icon } from './icons.js'
import { Skeleton, useDelayedFlag } from './skeleton.js'
import { Chip } from './ui.js'

/** S-16: the "+ New project" card — name + stack, runs new-project.sh in a
 * visible scaffold terminal. */
function NewProjectCard({ open, onToggle, onSubmit }: {
  open: boolean
  onToggle: (open: boolean) => void
  onSubmit: (name: string, stack: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [stack, setStack] = useState<string>(STACKS[0])
  const [busy, setBusy] = useState(false) // S-87: single-fire
  if (!open) {
    return (
      <button className="ov-card ov-new" onClick={() => onToggle(true)}><Icon name="plus" /> New project</button>
    )
  }
  const valid = PROJECT_NAME_RE.test(name)
  const submit = async () => {
    if (busy || !valid) return
    setBusy(true)
    try {
      await onSubmit(name, stack)
      onToggle(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ov-card ov-new-form">
      <div className="hd"><span className="nm">New project</span></div>
      <input
        autoFocus placeholder="name (lowercase, digits, dashes)" value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') void submit() }}
      />
      <select value={stack} onChange={e => setStack(e.target.value)}>
        {STACKS.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <div className="row">
        {/* S-87: disarmed while the scaffold request is in flight */}
        <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>
          <Icon name="play" size={12} /> {busy ? 'Scaffolding…' : 'Scaffold'}
        </button>
        <button className="btn btn-ghost" onClick={() => onToggle(false)}>cancel</button>
      </div>
    </div>
  )
}

interface Props {
  projects: ProjectInfo[] | null
  sessions: SessionInfo[]
  error: string | null
  /** S-20: from /api/gh — a repo without a GitHub remote must NOT trip this */
  ghConnected: boolean
  onSpawn: (kind: SpawnKind, cwd: string) => void
  onOpenSession: (id: string) => void
  onOpenProject: (p: ProjectInfo) => void
  onNewProject: (name: string, stack: string) => Promise<void>
  newProjectOpen: boolean
  onNewProjectToggle: (open: boolean) => void
}

export default function Overview({
  projects, sessions, error, ghConnected, onSpawn, onOpenSession, onOpenProject,
  onNewProject, newProjectOpen, onNewProjectToggle,
}: Props) {
  const waiting = sessions.filter(s => s.status === 'waiting')
  const showSkeleton = useDelayedFlag(projects === null && error === null) // S-89

  return (
    <div className="ov">
      {waiting.map(s => (
        <div key={s.id} className="ov-needs" data-session-id={s.id}>
          <Chip tone="warn">NEEDS YOU</Chip>
          <span className="msg">{labelFor(s)} is waiting for input</span>
          <button className="btn jump" onClick={() => onOpenSession(s.id)}>Jump in →</button>
        </div>
      ))}

      {/* S-89: geometry-matched card skeletons after the grace window */}
      {!projects && !error && showSkeleton && (
        <div className="ov-grid">
          {[0, 1, 2].map(i => <Skeleton key={i} className="ov-skel" />)}
        </div>
      )}
      {error && <p className="err">{error}</p>}

      <div className="ov-grid">
        {projects?.map(p => {
          const live = sessions.filter(s => s.cwd === p.path && s.status !== 'exited').length
          const at = phaseIndex(p.phase)
          return (
            <div key={p.path} className="ov-card" data-phase={p.phase}>
              <div className="hd">
                {/* S-4: card title opens the project homepage tab */}
                <span className="nm link" onClick={() => onOpenProject(p)}>{p.name}</span>
                <Chip tone={p.phase === 'untracked' ? 'warn' : 'accent'} className="ph">{p.phase}</Chip>
              </div>
              {at >= 0 && (
                <div className="ov-seg">
                  {PHASES.map((ph, i) => (
                    <i key={ph} className={i < at ? 'done' : i === at ? 'cur' : ''} title={ph} />
                  ))}
                </div>
              )}
              <div className="ov-meta">
                {p.storiesTotal != null && <span>story <b>{p.storiesDone}/{p.storiesTotal}</b></span>}
                <span><b className="mono"><ProjectMeta p={p} /></b></span>
                <span>issues <b>{p.openIssues ?? '—'}</b></span>
                {live > 0 && <span><b>{live} session{live === 1 ? '' : 's'}</b></span>}
              </div>
              <ProjectActions p={p} onSpawn={onSpawn} />
            </div>
          )
        })}
        {projects && (
          <NewProjectCard open={newProjectOpen} onToggle={onNewProjectToggle} onSubmit={onNewProject} />
        )}
      </div>

      {!ghConnected && <p className="ov-ghnote">GitHub not connected — issue counts unavailable</p>}
    </div>
  )
}
