import { useEffect, useMemo, useState } from 'react'
import { getGhStatus, getProjects, getSessions, spawnSession, type ProjectInfo, type ProjectRoot, type SessionInfo, type SpawnKind } from './api.js'
import { buildActions } from './actions.js'
import Overview from './Overview.js'
import Palette from './Palette.js'
import { projectTabId } from './ProjectBits.js'
import ProjectHome from './ProjectHome.js'
import { titleFor } from './format.js'
import { browserNotifyDeps, createNotifier } from './notify.js'
import { createSessionStore } from './sessionStore.js'
import SessionTree, { StatusDot } from './SessionTree.js'
import TerminalView from './TerminalView.js'

const OVERVIEW = 'overview'

type Tab =
  | { kind: 'session'; id: string; title: string }
  | { kind: 'project'; id: string; name: string; root: ProjectRoot; path: string; title: string }

const sessionTab = (s: SessionInfo): Tab =>
  ({ kind: 'session', id: s.id, title: titleFor(s.kind, s.cwd) })

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [ghUp, setGhUp] = useState(true) // optimistic until /api/gh answers
  const [error, setError] = useState<string | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeTab, setActiveTab] = useState<string>(OVERVIEW)
  const [paletteOpen, setPaletteOpen] = useState(false)

  // S-10: Ctrl+K anywhere — capture phase so a focused terminal can't eat it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
        setPaletteOpen(open => !open)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // S-5: one SSE subscription mirrors session status into the tree — no polling.
  // S-8/S-23: the same stream drives notifications, app badge, and tab title.
  const store = useMemo(() => createSessionStore(), [])
  const notifier = useMemo(() => createNotifier(browserNotifyDeps()), [])
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  useEffect(() => {
    const unsub = store.subscribe(() => {
      const list = store.sessions()
      setSessions(list)
      void notifier.onSessions(list)
    })
    // seed both — the snapshot may land before this effect subscribes
    setSessions(store.sessions())
    void notifier.onSessions(store.sessions())
    return () => { unsub(); store.dispose() }
  }, [store, notifier])

  useEffect(() => {
    getProjects().then(setProjects).catch(e => setError(String(e)))
    getGhStatus().then(s => setGhUp(s.connected)).catch(() => setGhUp(false))
    // S-6: a reload reattaches to every live pty — waiting/idle included,
    // they're still running processes (review finding on T-5).
    getSessions().then(list => {
      const live = list.filter(s => s.status !== 'exited')
      if (live.length === 0) return
      setTabs(t => [
        ...t,
        ...live.filter(s => !t.some(x => x.id === s.id)).map(sessionTab),
      ])
    }).catch(() => { /* sessions list is cosmetic at boot; terminals still work */ })
  }, [])

  const openSession = (id: string) => {
    const s = sessions.find(x => x.id === id)
    setTabs(t => t.some(x => x.id === id)
      ? t
      : [...t, s ? sessionTab(s) : { kind: 'session', id, title: id }])
    setActiveTab(id)
  }
  // S-4: clicking a project opens its homepage as a tab.
  const openProject = (p: ProjectInfo) => {
    const id = projectTabId(p.path)
    setTabs(t => t.some(x => x.id === id)
      ? t
      : [...t, { kind: 'project', id, name: p.name, root: p.root, path: p.path, title: `${p.name} ⌂` }])
    setActiveTab(id)
  }
  const spawn = async (kind: SpawnKind, cwd?: string) => {
    try {
      const s = await spawnSession(kind, cwd)
      setTabs(t => [...t, sessionTab(s)])
      setActiveTab(s.id)
    } catch (e) {
      setError(String(e))
    }
  }
  const closeTab = (id: string) => {
    setTabs(t => {
      const rest = t.filter(x => x.id !== id)
      if (activeTab === id) setActiveTab(rest.length ? rest[rest.length - 1]!.id : OVERVIEW)
      return rest
    })
  }

  const statusOf = (id: string) => sessions.find(s => s.id === id)?.status
  const waiting = sessions.filter(s => s.status === 'waiting').length
  const live = sessions.filter(s => s.status !== 'exited').length

  return (
    <div className="app">
      {/* S-17: visible only in the installed PWA's window-controls-overlay mode */}
      <div className="titlebar">
        <span>⌂ Home Base</span>
        {waiting > 0 && <span className="warn">{waiting} waiting</span>}
      </div>
      <div className="shell">
        <div className="act">
          <button className={activeTab === OVERVIEW ? 'on' : ''} title="Overview" onClick={() => setActiveTab(OVERVIEW)}>⌂</button>
          <button title="New terminal (~)" onClick={() => spawn('bash')}>🖥</button>
          <button className="spacer" title="Help — not built yet" disabled>?</button>
        </div>

        <SessionTree
          sessions={sessions}
          projects={projects}
          error={error}
          activeTab={activeTab}
          onOpenSession={openSession}
          onOpenProject={openProject}
          onSpawn={spawn}
        />

        <main className="stage">
          <div className="tabs">
            <button className={`tab${activeTab === OVERVIEW ? ' on' : ''}`} onClick={() => setActiveTab(OVERVIEW)}>
              ⌂ Overview
            </button>
            {tabs.map(t => {
              const st = t.kind === 'session' ? statusOf(t.id) : undefined
              return (
                <button key={t.id} className={`tab${t.id === activeTab ? ' on' : ''}`}
                  data-tab-id={t.id} data-session-id={t.kind === 'session' ? t.id : undefined}
                  onClick={() => setActiveTab(t.id)}>
                  {st && <StatusDot status={st} />}
                  {t.title}
                  <span className="x" onClick={e => { e.stopPropagation(); closeTab(t.id) }}>✕</span>
                </button>
              )
            })}
          </div>

          <div className="stage-body">
            {activeTab === OVERVIEW && (
              <Overview
                projects={projects}
                sessions={sessions}
                error={error}
                ghConnected={ghUp}
                onSpawn={spawn}
                onOpenSession={openSession}
                onOpenProject={openProject}
              />
            )}
            {tabs.map(t => t.kind === 'session'
              ? <TerminalView key={t.id} sessionId={t.id} active={t.id === activeTab} />
              : (
                <div key={t.id} className="ph-host" hidden={t.id !== activeTab}>
                  <ProjectHome name={t.name} root={t.root} ghConnected={ghUp} onSpawn={spawn} />
                </div>
              ))}
          </div>

          <div className="statusbar">
            <span className="ok">● {live} session{live === 1 ? '' : 's'}</span>
            {waiting > 0 && <span className="warn">{waiting} waiting</span>}
            <span className="right">Ctrl+K · theme: midnight</span>
          </div>
        </main>

        {paletteOpen && (
          <Palette
            actions={buildActions({
              projects: projects ?? [],
              sessions,
              onSpawn: spawn,
              onOpenProject: openProject,
              onOpenSession: openSession,
            })}
            onClose={() => setPaletteOpen(false)}
          />
        )}
      </div>
    </div>
  )
}
