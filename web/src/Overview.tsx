import type { ProjectInfo, SessionInfo, SpawnKind } from './api.js'
import { ProjectActions, ProjectMeta } from './ProjectBits.js'
import { titleFor } from './SessionTree.js'

/** Tracked pipeline order for the card segment bars (untracked has no bar). */
const PIPELINE = ['idea', 'design', 'spec', 'plan', 'execute', 'verify'] as const

interface Props {
  projects: ProjectInfo[] | null
  sessions: SessionInfo[]
  error: string | null
  onSpawn: (kind: SpawnKind, cwd: string) => void
  onOpenSession: (id: string) => void
}

export default function Overview({ projects, sessions, error, onSpawn, onOpenSession }: Props) {
  const waiting = sessions.filter(s => s.status === 'waiting')
  // S-20: null = gh couldn't answer (missing/unauthenticated), 0 = zero issues
  const ghDown = (projects ?? []).some(p => p.openIssues === null)

  return (
    <div className="ov">
      {waiting.map(s => (
        <div key={s.id} className="ov-needs" data-session-id={s.id}>
          <span className="tag">NEEDS YOU</span>
          <span className="msg">{titleFor(s.kind, s.cwd)} is waiting for input</span>
          <button className="act" onClick={() => onOpenSession(s.id)}>Jump in →</button>
        </div>
      ))}

      {!projects && !error && <p style={{ color: 'var(--dim)' }}>Scanning…</p>}
      {error && <p className="err">{error}</p>}

      <div className="ov-grid">
        {projects?.map(p => {
          const live = sessions.filter(s => s.cwd === p.path && s.status !== 'exited').length
          const at = PIPELINE.indexOf(p.phase as typeof PIPELINE[number])
          return (
            <div key={p.path} className="ov-card" data-phase={p.phase}>
              <div className="hd">
                <span className="nm">{p.name}</span>
                <span className={`ph${p.phase === 'untracked' ? ' untracked' : ''}`}>{p.phase}</span>
              </div>
              {at >= 0 && (
                <div className="ov-seg">
                  {PIPELINE.map((ph, i) => (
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
      </div>

      {ghDown && <p className="ov-ghnote">GitHub not connected — issue counts unavailable</p>}
    </div>
  )
}
