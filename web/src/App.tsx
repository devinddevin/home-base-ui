import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  getGhStatus, getPrefs, getProjects, getSessions, putPrefs, spawnSession,
  type ProjectInfo, type ProjectRoot, type SessionInfo, type SpawnKind,
} from './api.js'
import { buildActions, contributeActions } from './actions.js'
import { basename, titleFor } from './format.js'
import { reconcileLayout, type StageLayout, type TabDescriptor } from './layout.js'
import { browserNotifyDeps, createNotifier } from './notify.js'
import Overview from './Overview.js'
import Palette from './Palette.js'
import { projectTabId } from './ProjectBits.js'
import ProjectHome from './ProjectHome.js'
import { createSessionStore } from './sessionStore.js'
import SessionTree, { StatusDot } from './SessionTree.js'
import TerminalView from './TerminalView.js'

const OVERVIEW = 'overview'
const PERSIST_DEBOUNCE_MS = 400

type Tab =
  | { kind: 'session'; id: string; title: string }
  | { kind: 'project'; id: string; name: string; root: ProjectRoot; path: string; title: string }
  // S-7: a saved session whose pty died with the server — confirm to respawn
  | { kind: 'placeholder'; id: string; title: string; spawnKind: SpawnKind; cwd: string }

const sessionTab = (s: SessionInfo): Tab =>
  ({ kind: 'session', id: s.id, title: titleFor(s.kind, s.cwd) })
const projectTab = (p: { name: string; root: ProjectRoot; path: string }): Tab =>
  ({ kind: 'project', id: projectTabId(p.path), name: p.name, root: p.root, path: p.path, title: `${p.name} ⌂` })

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [ghUp, setGhUp] = useState(true) // optimistic until /api/gh answers
  const [error, setError] = useState<string | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([])
  // S-11: the stage is one or two panes; rightIds lists the tabs living in
  // the right pane. Each pane shows its own active tab.
  const [rightIds, setRightIds] = useState<string[]>([])
  const [activeLeft, setActiveLeft] = useState<string>(OVERVIEW)
  const [activeRight, setActiveRight] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<string>(OVERVIEW) // focus, for strip styling
  const [dropHint, setDropHint] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const prefsDoc = useRef<Record<string, unknown>>({})
  const restored = useRef(false) // gate persistence until the boot restore ran
  const placeholderSeq = useRef(0)
  // last-known kind/cwd per session id — an open tab must keep serializing
  // even after its session vanishes (server restart), or the persist effect
  // would clobber the saved layout the moment the SSE stream reconnects empty
  const sessionMeta = useRef(new Map<string, { kind: SpawnKind; cwd: string }>())
  const rememberSessions = (list: SessionInfo[]) => {
    for (const s of list) sessionMeta.current.set(s.id, { kind: s.kind, cwd: s.cwd })
  }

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
      rememberSessions(list)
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
    // S-7/S-11: restore the saved arrangement; dead sessions become
    // confirm-to-respawn placeholders and nothing auto-runs.
    // S-6: any live pty not in the layout still gets a tab.
    Promise.all([
      getPrefs().catch(() => ({} as Record<string, unknown>)),
      getSessions().catch(() => [] as SessionInfo[]),
    ]).then(([prefs, list]) => {
      prefsDoc.current = prefs
      rememberSessions(list)
      const live = list.filter(s => s.status !== 'exited')
      const byId = new Map(live.map(s => [s.id, s]))
      let nextTabs: Tab[] = []
      let right: string[] = []
      let active: string | null = null

      const layout = prefs.layout as StageLayout | undefined
      if (layout && Array.isArray(layout.tabs)) {
        const r = reconcileLayout(layout, list)
        nextTabs = r.tabs.map(rt => {
          if (rt.kind === 'project') return projectTab(rt)
          if (rt.kind === 'session') return sessionTab(byId.get(rt.id)!)
          const id = `ph:${placeholderSeq.current++}`
          return { kind: 'placeholder', id, title: `${rt.spawnKind} · ${basename(rt.cwd)}`, spawnKind: rt.spawnKind, cwd: rt.cwd }
        })
        right = r.right.map(i => nextTabs[i]!.id)
        active = r.active !== null ? nextTabs[r.active]!.id : null
      }
      const known = new Set(nextTabs.map(t => t.id))
      nextTabs = [...nextTabs, ...live.filter(s => !known.has(s.id)).map(sessionTab)]

      setTabs(nextTabs)
      setRightIds(right)
      if (right.length > 0) setActiveRight(right[right.length - 1]!)
      if (active !== null) {
        setActiveTab(active)
        if (right.includes(active)) setActiveRight(active)
        else setActiveLeft(active)
      }
      restored.current = true
    })
  }, [])

  // S-11: persist the arrangement (debounced) so the next visit restores it.
  useEffect(() => {
    if (!restored.current) return
    const t = setTimeout(() => {
      const descriptors: TabDescriptor[] = []
      const idxOf = new Map<string, number>()
      for (const tab of tabs) {
        let d: TabDescriptor | null = null
        if (tab.kind === 'project') d = { kind: 'project', name: tab.name, root: tab.root, path: tab.path }
        else if (tab.kind === 'placeholder') d = { kind: 'session', spawnKind: tab.spawnKind, cwd: tab.cwd }
        else {
          // last-known meta, not the live list — an open tab persists even
          // if its session just died with the server
          const meta = sessionMeta.current.get(tab.id)
          if (meta) d = { kind: 'session', spawnKind: meta.kind, cwd: meta.cwd }
        }
        if (d) {
          idxOf.set(tab.id, descriptors.length)
          descriptors.push(d)
        }
      }
      const layout: StageLayout = {
        tabs: descriptors,
        right: rightIds.map(id => idxOf.get(id)).filter((n): n is number => n !== undefined),
        active: idxOf.get(activeTab) ?? null,
      }
      const doc = { ...prefsDoc.current, layout }
      prefsDoc.current = doc
      putPrefs(doc).catch(() => { /* persistence is best-effort */ })
    }, PERSIST_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [tabs, rightIds, activeTab, sessions])

  const focusTab = (id: string) => {
    setActiveTab(id)
    if (rightIds.includes(id)) setActiveRight(id)
    else setActiveLeft(id)
  }
  const openSession = (id: string) => {
    const s = sessions.find(x => x.id === id)
    setTabs(t => t.some(x => x.id === id)
      ? t
      : [...t, s ? sessionTab(s) : { kind: 'session', id, title: id }])
    focusTab(id)
  }
  // S-4: clicking a project opens its homepage as a tab.
  const openProject = (p: ProjectInfo) => {
    setTabs(t => t.some(x => x.id === projectTabId(p.path)) ? t : [...t, projectTab(p)])
    focusTab(projectTabId(p.path))
  }
  const spawn = async (kind: SpawnKind, cwd?: string) => {
    try {
      const s = await spawnSession(kind, cwd)
      rememberSessions([s])
      setTabs(t => [...t, sessionTab(s)])
      focusTab(s.id)
    } catch (e) {
      setError(String(e))
    }
  }
  // S-7: the ONLY path that revives a dead session — an explicit click.
  const respawn = async (tab: Tab & { kind: 'placeholder' }) => {
    try {
      const s = await spawnSession(tab.spawnKind, tab.cwd)
      rememberSessions([s])
      setTabs(t => t.map(x => (x.id === tab.id ? sessionTab(s) : x)))
      setRightIds(r => r.map(id => (id === tab.id ? s.id : id)))
      if (activeRight === tab.id) setActiveRight(s.id)
      if (activeLeft === tab.id) setActiveLeft(s.id)
      setActiveTab(a => (a === tab.id ? s.id : a))
    } catch (e) {
      setError(String(e))
    }
  }
  const closeTab = (id: string) => {
    setTabs(t => t.filter(x => x.id !== id))
    setRightIds(r => {
      const rest = r.filter(x => x !== id)
      if (activeRight === id) setActiveRight(rest.length ? rest[rest.length - 1]! : null)
      return rest
    })
    if (activeLeft === id) setActiveLeft(OVERVIEW)
    setActiveTab(a => (a === id ? OVERVIEW : a))
  }

  // S-11: split — move a tab into (or out of) the right pane.
  const splitRight = (id: string) => {
    if (id === OVERVIEW) return
    setRightIds(r => (r.includes(id) ? r : [...r, id]))
    setActiveRight(id)
    if (activeLeft === id) setActiveLeft(OVERVIEW)
    setActiveTab(id)
  }
  const unsplit = (id: string) => {
    setRightIds(r => {
      const rest = r.filter(x => x !== id)
      if (activeRight === id) setActiveRight(rest.length ? rest[rest.length - 1]! : null)
      return rest
    })
    setActiveLeft(id)
    setActiveTab(id)
  }

  // S-10/S-11: split actions live in the palette via the action registry.
  useEffect(() => contributeActions(() => {
    if (activeTab === OVERVIEW) return []
    return rightIds.includes(activeTab)
      ? [{ id: 'split:left', title: 'Unsplit — move tab left', run: () => unsplit(activeTab) }]
      : [{ id: 'split:right', title: 'Split — move tab right', run: () => splitRight(activeTab) }]
  }), [activeTab, rightIds, activeLeft, activeRight]) // handlers close over current state

  // S-11: dragging a tab to the right stage edge splits.
  const onStageDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('text/tab-id')) return
    const rect = e.currentTarget.getBoundingClientRect()
    const inEdge = e.clientX > rect.right - rect.width * 0.15
    setDropHint(inEdge)
    if (inEdge) e.preventDefault()
  }
  const onStageDrop = (e: DragEvent) => {
    const id = e.dataTransfer.getData('text/tab-id')
    setDropHint(false)
    if (id) splitRight(id)
  }

  const statusOf = (id: string) => sessions.find(s => s.id === id)?.status
  const waiting = sessions.filter(s => s.status === 'waiting').length
  const live = sessions.filter(s => s.status !== 'exited').length
  const leftTabs = tabs.filter(t => !rightIds.includes(t.id))
  const rightTabs = tabs.filter(t => rightIds.includes(t.id))

  const paneView = (t: Tab, shownId: string | null) => {
    if (t.kind === 'session') return <TerminalView key={t.id} sessionId={t.id} active={t.id === shownId} />
    if (t.kind === 'project') {
      return (
        <div key={t.id} className="ph-host" hidden={t.id !== shownId}>
          <ProjectHome name={t.name} root={t.root} ghConnected={ghUp} onSpawn={spawn} />
        </div>
      )
    }
    return (
      <div key={t.id} className="dead-host" hidden={t.id !== shownId} data-placeholder={t.id}>
        <div className="dead-card">
          <p>This <b>{t.spawnKind}</b> session in <span className="mono">{t.cwd}</span> died with the server.</p>
          <p className="dim">Nothing re-runs without your say-so.</p>
          <button onClick={() => respawn(t)}>▶ Respawn {t.spawnKind}</button>
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      {/* S-17: visible only in the installed PWA's window-controls-overlay mode */}
      <div className="titlebar">
        <span>⌂ Home Base</span>
        {waiting > 0 && <span className="warn">{waiting} waiting</span>}
      </div>
      <div className="shell">
        <div className="act">
          <button className={activeTab === OVERVIEW ? 'on' : ''} title="Overview" onClick={() => focusTab(OVERVIEW)}>⌂</button>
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
            <button className={`tab${activeTab === OVERVIEW ? ' on' : ''}`} onClick={() => focusTab(OVERVIEW)}>
              ⌂ Overview
            </button>
            {tabs.map(t => {
              const st = t.kind === 'session' ? statusOf(t.id) : undefined
              return (
                <button key={t.id} className={`tab${t.id === activeTab ? ' on' : ''}`}
                  data-tab-id={t.id} data-session-id={t.kind === 'session' ? t.id : undefined}
                  draggable onDragStart={e => e.dataTransfer.setData('text/tab-id', t.id)}
                  onClick={() => focusTab(t.id)}>
                  {st && <StatusDot status={st} />}
                  {t.kind === 'placeholder' && <span className="dot" data-status="exited" />}
                  {t.title}
                  <span className="x" onClick={e => { e.stopPropagation(); closeTab(t.id) }}>✕</span>
                </button>
              )
            })}
          </div>

          <div className="stage-body" onDragOver={onStageDragOver}
            onDragLeave={() => setDropHint(false)} onDrop={onStageDrop}>
            <div className="pane">
              {activeLeft === OVERVIEW && (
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
              {leftTabs.map(t => paneView(t, activeLeft))}
            </div>
            {rightTabs.length > 0 && (
              <div className="pane">
                {rightTabs.map(t => paneView(t, activeRight))}
              </div>
            )}
            {dropHint && <div className="drop-edge" />}
          </div>

          <div className="statusbar">
            <span className="ok">● {live} session{live === 1 ? '' : 's'}</span>
            {waiting > 0 && <span className="warn">{waiting} waiting</span>}
            {rightTabs.length > 0 && <span>split ×2</span>}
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
