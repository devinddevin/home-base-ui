import type { ProjectInfo, SessionInfo, SpawnKind } from './api.js'

export const basename = (p: string) => p.split('/').filter(Boolean).at(-1) ?? p
export const titleFor = (kind: SpawnKind, cwd: string) => `${kind} · ${basename(cwd)}`

/** S-5: the glyph is pure render of store state — status flips repaint it. */
export const StatusDot = ({ status }: { status: SessionInfo['status'] }) => (
  <span className="dot" data-status={status} title={status} />
)

interface Props {
  sessions: SessionInfo[]
  projects: ProjectInfo[] | null
  error: string | null
  activeTab: string | null
  onOpenSession: (id: string) => void
  onSpawn: (kind: SpawnKind, cwd?: string) => void
}

export default function SessionTree({ sessions, projects, error, activeTab, onOpenSession, onSpawn }: Props) {
  return (
    <nav className="side">
      <div className="lbl">Sessions</div>
      {sessions.length === 0 && <div className="tree-item" style={{ cursor: 'default', color: 'var(--dim)' }}>none yet</div>}
      {sessions.map(s => (
        <button
          key={s.id}
          className={`tree-item${s.id === activeTab ? ' on' : ''}`}
          data-session-id={s.id}
          data-status={s.status}
          onClick={() => onOpenSession(s.id)}
        >
          <span className="r1"><StatusDot status={s.status} />{titleFor(s.kind, s.cwd)}</span>
          <span className="r2">{s.status}</span>
        </button>
      ))}

      <div className="lbl sect">Projects</div>
      {error && <p className="err">{error}</p>}
      {!projects && !error && <p style={{ color: 'var(--dim)' }}>Scanning…</p>}
      {projects?.map(p => (
        <div key={p.path} className="tree-item" style={{ cursor: 'default' }}>
          <span className="r1">{p.name}</span>
          <span className="r2">
            {p.phase} · {p.branch ?? 'no git'}{p.dirty ? ' ●' : ''}{p.ahead ? ` ${p.ahead}↑` : ''}
          </span>
          <span className="acts">
            <button onClick={() => onSpawn('claude', p.path)}>✦ Claude</button>
            <button onClick={() => onSpawn('bash', p.path)}>⬒ Shell</button>
          </span>
        </div>
      ))}
    </nav>
  )
}
