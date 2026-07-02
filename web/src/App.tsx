import { useEffect, useMemo, useState } from 'react'
import { getProjects, getSessions, spawnSession, type ProjectInfo, type SessionInfo, type SpawnKind } from './api.js'
import { createSessionStore } from './sessionStore.js'
import SessionTree, { StatusDot, titleFor } from './SessionTree.js'
import TerminalView from './TerminalView.js'

const OVERVIEW = 'overview'

interface Tab { sessionId: string; title: string }

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeTab, setActiveTab] = useState<string>(OVERVIEW)

  // S-5: one SSE subscription mirrors session status into the tree — no polling.
  const store = useMemo(() => createSessionStore(), [])
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  useEffect(() => {
    const unsub = store.subscribe(() => setSessions(store.sessions()))
    setSessions(store.sessions())
    return () => { unsub(); store.dispose() }
  }, [store])

  useEffect(() => {
    getProjects().then(setProjects).catch(e => setError(String(e)))
    // S-6: a reload reattaches to whatever is still running server-side.
    getSessions().then(list => {
      const running = list.filter(s => s.status === 'running')
      if (running.length === 0) return
      setTabs(t => [
        ...t,
        ...running
          .filter(s => !t.some(x => x.sessionId === s.id))
          .map(s => ({ sessionId: s.id, title: titleFor(s.kind, s.cwd) })),
      ])
    }).catch(() => { /* sessions list is cosmetic at boot; terminals still work */ })
  }, [])

  const openSession = (id: string) => {
    const s = sessions.find(x => x.id === id)
    setTabs(t => t.some(x => x.sessionId === id)
      ? t
      : [...t, { sessionId: id, title: s ? titleFor(s.kind, s.cwd) : id }])
    setActiveTab(id)
  }
  const spawn = async (kind: SpawnKind, cwd?: string) => {
    try {
      const s = await spawnSession(kind, cwd)
      setTabs(t => [...t, { sessionId: s.id, title: titleFor(s.kind, s.cwd) }])
      setActiveTab(s.id)
    } catch (e) {
      setError(String(e))
    }
  }
  const closeTab = (sessionId: string) => {
    setTabs(t => {
      const rest = t.filter(x => x.sessionId !== sessionId)
      if (activeTab === sessionId) setActiveTab(rest.length ? rest[rest.length - 1]!.sessionId : OVERVIEW)
      return rest
    })
  }

  const statusOf = (id: string) => sessions.find(s => s.id === id)?.status
  const waiting = sessions.filter(s => s.status === 'waiting').length
  const live = sessions.filter(s => s.status !== 'exited').length

  return (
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
        onSpawn={spawn}
      />

      <main className="stage">
        <div className="tabs">
          <button className={`tab${activeTab === OVERVIEW ? ' on' : ''}`} onClick={() => setActiveTab(OVERVIEW)}>
            ⌂ Overview
          </button>
          {tabs.map(t => {
            const st = statusOf(t.sessionId)
            return (
              <button key={t.sessionId} className={`tab${t.sessionId === activeTab ? ' on' : ''}`}
                data-session-id={t.sessionId} onClick={() => setActiveTab(t.sessionId)}>
                {st && <StatusDot status={st} />}
                {t.title}
                <span className="x" onClick={e => { e.stopPropagation(); closeTab(t.sessionId) }}>✕</span>
              </button>
            )
          })}
        </div>

        <div className="stage-body">
          {activeTab === OVERVIEW && (
            <div className="ov">
              <div className="ov-grid">
                {projects?.map(p => (
                  <div key={p.path} className="ov-card">
                    <div className="hd">
                      <span className="nm">{p.name}</span>
                      <span className="ph">{p.phase}</span>
                    </div>
                    <div className="meta">
                      {p.branch ?? 'no git'}{p.dirty ? ' ●' : ''}{p.ahead ? ` · ${p.ahead}↑` : ''}
                      {p.openIssues != null ? ` · ${p.openIssues} issues` : ' · —'}
                    </div>
                    <button onClick={() => spawn('claude', p.path)}>✦ Claude</button>
                    <button onClick={() => spawn('bash', p.path)}>⬒ Shell</button>
                  </div>
                ))}
              </div>
              {error && <p className="err">{error}</p>}
            </div>
          )}
          {tabs.map(t => (
            <TerminalView key={t.sessionId} sessionId={t.sessionId} active={t.sessionId === activeTab} />
          ))}
        </div>

        <div className="statusbar">
          <span className="ok">● {live} session{live === 1 ? '' : 's'}</span>
          {waiting > 0 && <span className="warn">{waiting} waiting</span>}
          <span className="right">theme: midnight</span>
        </div>
      </main>
    </div>
  )
}
