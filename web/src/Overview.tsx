import { PHASES, type ProjectInfo, type SessionInfo, type SpawnKind } from './api.js'
import { ProjectActions, ProjectMeta } from './ProjectBits.js'
import { titleFor } from './SessionTree.js'

interface Props {
  projects: ProjectInfo[] | null
  sessions: SessionInfo[]
  error: string | null
  /** S-20: from /api/gh — a repo without a GitHub remote must NOT trip this */
  ghConnected: boolean
  onSpawn: (kind: SpawnKind, cwd: string) => void
  onOpenSession: (id: string) => void
  onOpenProject: (p: ProjectInfo) => void
}

export default function Overview({ projects, sessions, error, ghConnected, onSpawn, onOpenSession, onOpenProject }: Props) {
  const waiting = sessions.filter(s => s.status === 'waiting')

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
          const at = p.phase === 'untracked' ? -1 : PHASES.indexOf(p.phase)
          return (
            <div key={p.path} className="ov-card" data-phase={p.phase}>
              <div className="hd">
                {/* S-4: card title opens the project homepage tab */}
                <span className="nm link" onClick={() => onOpenProject(p)}>{p.name}</span>
                <span className={`ph${p.phase === 'untracked' ? ' untracked' : ''}`}>{p.phase}</span>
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
      </div>

      {!ghConnected && <p className="ov-ghnote">GitHub not connected — issue counts unavailable</p>}
    </div>
  )
}
