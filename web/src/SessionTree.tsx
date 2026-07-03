import type { ProjectInfo, SessionInfo, SpawnKind } from './api.js'
import { labelFor, productName } from './format.js'
import { ProjectActions, ProjectMeta, projectTabId } from './ProjectBits.js'

/** S-5: the glyph is pure render of store state — status flips repaint it. */
export const StatusDot = ({ status }: { status: SessionInfo['status'] }) => (
  <span className="dot" data-status={status} title={status} />
)

/** S-74: unseen output on a non-visible session — distinct from StatusDot. */
export const ActivityDot = () => (
  <span className="act-dot" title="new output since last viewed" />
)

interface Props {
  sessions: SessionInfo[]
  projects: ProjectInfo[] | null
  error: string | null
  activeTab: string | null
  /** S-74 (named apart from attention.ts's predicate — this one is wired) */
  activityFor: (id: string) => boolean
  onOpenSession: (id: string) => void
  onOpenProject: (p: ProjectInfo) => void
  onSpawn: (kind: SpawnKind, cwd?: string) => void
  /** S-71: right-click a session row → Kill/Restart/Rename/Clear menu. */
  onSessionMenu: (id: string, x: number, y: number) => void
}

export default function SessionTree({
  sessions, projects, error, activeTab, activityFor,
  onOpenSession, onOpenProject, onSpawn, onSessionMenu,
}: Props) {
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
          onContextMenu={e => { e.preventDefault(); onSessionMenu(s.id, e.clientX, e.clientY) }}
        >
          <span className="r1">
            <StatusDot status={s.status} />
            {labelFor(s)}
            {activityFor(s.id) && <ActivityDot />}
          </span>
          {/* S-72: the second row keeps the product name visible even when an
              OSC title or rename replaced the label */}
          <span className="r2">{productName(s.kind)} · {s.status}</span>
        </button>
      ))}

      <div className="lbl sect">Projects</div>
      {error && <p className="err">{error}</p>}
      {!projects && !error && <p style={{ color: 'var(--dim)' }}>Scanning…</p>}
      {projects?.map(p => (
        // S-4: clicking a project opens its homepage tab
        <div key={p.path} className={`tree-item${activeTab === projectTabId(p.path) ? ' on' : ''}`}
          data-project={p.name} onClick={() => onOpenProject(p)}>
          <span className="r1">{p.name}</span>
          <span className="r2">
            {p.phase} · <ProjectMeta p={p} />
          </span>
          <span className="acts" onClick={e => e.stopPropagation()}>
            <ProjectActions p={p} onSpawn={onSpawn} />
          </span>
        </div>
      ))}
    </nav>
  )
}
