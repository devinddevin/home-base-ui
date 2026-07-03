import { useEffect, useMemo, useReducer, useRef, useState, type DragEvent } from 'react'
import {
  clearSession, getGhStatus, getPrefs, getProjects, getSessions, getThemes, killSession, putPrefs,
  renameSession, runTask, scaffoldProject, spawnSession,
  type ProjectInfo, type SessionInfo, type SpawnKind, type StageLayout, type TabDescriptor, type TaskRef, type Theme,
} from './api.js'
import Appearance from './Appearance.js'
import { hasActivity, nextWaiting } from './attention.js'
import { popClosed, pushClosed } from './closedStack.js'
import Help from './Help.js'
import { Icon } from './icons.js'
import Toasts from './Toasts.js'
import { pushToast } from './toasts.js'
import ModalHost, { type OverlayId } from './ModalHost.js'
import SessionMenu from './SessionMenu.js'
import { applyTheme, DEFAULT_THEME, PRESETS, resolveInitialTheme, themeIdOf } from './theme.js'
import { buildActions, contributeActions } from './actions.js'
import { labelFor, productName, titleFor } from './format.js'
import { altIntent, cycleTab } from './keys.js'
import { reconcileLayout, restoreProjectTabs, sanitizeLayout, serializeLayout, type RestoredTab } from './layout.js'
import { browserNotifyDeps, createNotifier } from './notify.js'
import Overview from './Overview.js'
import Palette from './Palette.js'
import Preview from './Preview.js'
import { projectTabId } from './ProjectBits.js'
import ProjectHome from './ProjectHome.js'
import { createSessionStore } from './sessionStore.js'
import SessionTree, { ActivityDot, StatusDot } from './SessionTree.js'
import { initialStage, OVERVIEW, stageReducer, type Tab } from './stage.js'
import TerminalView from './TerminalView.js'

const PERSIST_DEBOUNCE_MS = 400
const PERSIST_MAX_WAIT_MS = 1500

/** Ctrl+K policy: toggle the palette; any other overlay is replaced, never
 * stacked (S-63). Lives here — it's App's keyboard policy, not the host's. */
export const togglePalette = (open: OverlayId | null): OverlayId | null =>
  open === 'palette' ? null : 'palette'

// S-69: titles stay text-only (the palette and format.ts reuse them); the
// kind glyph is an <Icon> the tab row adds, not part of the title string.
// S-72/S-73: the stored title is only the creation-time fallback — live
// session tabs re-derive their label from the store on every render.
const sessionTab = (s: SessionInfo): Tab =>
  ({ kind: 'session', id: s.id, title: labelFor(s) })
const projectTab = (p: { name: string; root: ProjectInfo['root']; path: string }): Tab =>
  ({ kind: 'project', id: projectTabId(p.path), name: p.name, root: p.root, path: p.path, title: p.name })
const previewTab = (p: { name: string; root: ProjectInfo['root']; path: string; file: string }): Tab => ({
  kind: 'preview', id: `prev:${p.path}:${p.file}`,
  name: p.name, root: p.root, path: p.path, file: p.file, title: p.file,
})

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [ghUp, setGhUp] = useState(true) // optimistic until /api/gh answers
  const [error, setError] = useState<string | null>(null)
  const [stage, dispatch] = useReducer(stageReducer, initialStage)
  const stageRef = useRef(stage)
  stageRef.current = stage
  const [dropHint, setDropHint] = useState(false)
  // S-63: ONE overlay slot — palette and appearance share it, so opening
  // either necessarily replaces the other. ModalHost renders whichever is up.
  const [overlay, setOverlay] = useState<OverlayId | null>(null)
  const overlayRef = useRef<OverlayId | null>(null)
  overlayRef.current = overlay
  // S-80: the split divider's ratio — left pane's share, persisted in the
  // saved layout. S-78: copy-on-select, a persisted Appearance toggle.
  // (Declared here: the persist effect below reads them.)
  const [splitRatio, setSplitRatio] = useState(0.5)
  const splitRatioRef = useRef(0.5)
  splitRatioRef.current = splitRatio
  const [copyOnSelect, setCopyOnSelect] = useState(false)
  const restored = useRef(false) // gate persistence until the boot restore ran
  const placeholderSeq = useRef(0)
  // S-11 "per project": the latest per-project sub-arrangements, from the
  // boot prefs and refreshed by our own serializations.
  const savedProjects = useRef<NonNullable<StageLayout['projects']>>({})
  // last-known kind/cwd per session id — an open tab must keep serializing
  // even after its session vanishes (server restart), or the persist effect
  // would clobber the saved layout the moment the SSE stream reconnects empty.
  // task sessions also keep their origin ref so their placeholders respawn.
  const sessionMeta = useRef(new Map<string, { kind: SpawnKind; cwd: string; task?: TaskRef }>())
  const rememberSessions = (list: SessionInfo[]) => {
    for (const s of list)
      sessionMeta.current.set(s.id, { kind: s.kind, cwd: s.cwd, task: sessionMeta.current.get(s.id)?.task })
  }
  const descriptorOf = (t: Tab): TabDescriptor | null => {
    if (t.kind === 'project') return { kind: 'project', name: t.name, root: t.root, path: t.path }
    if (t.kind === 'preview') return { kind: 'preview', name: t.name, root: t.root, path: t.path, file: t.file }
    if (t.kind === 'placeholder') return { kind: 'session', spawnKind: t.spawnKind, cwd: t.cwd, task: t.task }
    const meta = sessionMeta.current.get(t.id)
    // scaffolds are one-shot: name+stack aren't persisted and new-project.sh
    // can't run twice, so a saved scaffold tab would only ever be a dead
    // placeholder that errors on respawn (altitude finding) — don't save it
    if (!meta || meta.kind === 'scaffold') return null
    return { kind: 'session', spawnKind: meta.kind, cwd: meta.cwd, task: meta.task }
  }
  const toTab = (rt: RestoredTab, byId: Map<string, SessionInfo>): Tab => {
    if (rt.kind === 'project') return projectTab(rt)
    if (rt.kind === 'preview') return previewTab(rt)
    if (rt.kind === 'session') {
      const s = byId.get(rt.id)
      return s ? sessionTab(s) : { kind: 'session', id: rt.id, title: rt.id }
    }
    const id = `ph:${placeholderSeq.current++}`
    return { kind: 'placeholder', id, title: titleFor(rt.spawnKind, rt.cwd), spawnKind: rt.spawnKind, cwd: rt.cwd, task: rt.task }
  }

  // S-10: Ctrl+K anywhere — capture phase so a focused terminal can't eat it.
  // S-75: Alt+J cycles focus through the sessions that are waiting for you.
  // S-81: the Alt tab model (1…9 / ←→ / W / 0) — same capture phase, so it
  // works while a terminal holds focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
        setOverlay(togglePalette) // S-63: replaces any other open overlay
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        e.stopPropagation()
        jumpToWaitingRef.current()
      }
      // S-88: Ctrl+/ toggles help (any overlay state — it replaces, S-63)
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === '/') {
        e.preventDefault()
        e.stopPropagation()
        setOverlay(open => (open === 'help' ? null : 'help'))
        return
      }
      // no tab surgery behind a modal — the overlay owns the keyboard while
      // it's up (review finding: Alt+W closed tabs under an open palette)
      if (overlayRef.current !== null) return
      // S-85: Alt+T reopens the most recently closed tab
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        e.stopPropagation()
        reopenClosedRef.current()
        return
      }
      const st = stageRef.current
      const intent = altIntent(e, [OVERVIEW, ...st.tabs.map(t => t.id)], st.activeTab)
      if (intent) {
        e.preventDefault()
        e.stopPropagation()
        dispatch(intent.type === 'focus' ? { type: 'focus', id: intent.id } : { type: 'close', id: intent.id })
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // S-5: one SSE subscription mirrors session status into the tree — no polling.
  // S-8/S-23: the same stream drives notifications, app badge, and tab title.
  // S-76: clicking a notification lands on that session — through a ref, since
  // openSession closes over state defined below.
  const openSessionRef = useRef<(id: string) => void>(() => {})
  const jumpToWaitingRef = useRef<() => void>(() => {})
  const store = useMemo(() => createSessionStore(), [])
  const notifier = useMemo(
    () => createNotifier(browserNotifyDeps(), id => openSessionRef.current(id)),
    [],
  )
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const sessionsRef = useRef<SessionInfo[]>([])
  sessionsRef.current = sessions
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
    // S-50: paint the Overview from the fast git-only scan, then fill the
    // issue chips from the full one (gh calls cost ~700 ms). The fast result
    // must not overwrite a full result that somehow lands first.
    getProjects(false).then(p => setProjects(prev => prev ?? p)).catch(() => {})
    getProjects().then(setProjects).catch(e => setError(String(e)))
    getGhStatus().then(s => setGhUp(s.connected)).catch(() => setGhUp(false))
    // S-7/S-11: restore the saved arrangement; dead sessions become
    // confirm-to-respawn placeholders and nothing auto-runs.
    // S-6: any live pty not in the layout still gets a tab.
    // S-14: the persisted theme applies on boot (before then, the shell
    // paints from shell.css's static midnight fallback).
    Promise.all([
      getPrefs().catch(() => ({} as Record<string, unknown>)),
      getSessions().catch(() => [] as SessionInfo[]),
      getThemes().catch(() => ({ custom: [] as Theme[], oldActive: null })),
    ]).then(([prefs, list, themes]) => {
      lastPrefs.current = prefs
      setCustomThemes(themes.custom)
      // prefs' id wins; else theme.ts migrates the old cockpit's selection
      const boot = resolveInitialTheme(prefs.theme, themes.custom, themes.oldActive)
      pickThemeLocal(boot.theme, boot.id)
      rememberSessions(list)
      const live = list.filter(s => s.status !== 'exited')
      const byId = new Map(live.map(s => [s.id, s]))
      let nextTabs: Tab[] = []
      let right: string[] = []
      let active: string | null = null
      let activeLeft: string | null = null
      let activeRight: string | null = null

      if (prefs.copyOnSelect === true) setCopyOnSelect(true) // S-78
      const layout = sanitizeLayout(prefs.layout)
      if (layout) {
        if (layout.splitRatio !== undefined) setSplitRatio(layout.splitRatio) // S-80
        savedProjects.current = layout.projects ?? {}
        const r = reconcileLayout(layout, list)
        nextTabs = r.tabs.map(rt => toTab(rt, byId))
        right = r.right.map(i => nextTabs[i]!.id)
        const idOf = (i: number | null) => (i !== null ? nextTabs[i]!.id : null)
        active = idOf(r.active)
        activeLeft = idOf(r.activeLeft)
        activeRight = idOf(r.activeRight)
      }
      const known = new Set(nextTabs.map(t => t.id))
      nextTabs = [...nextTabs, ...live.filter(s => !known.has(s.id)).map(sessionTab)]

      dispatch({ type: 'restore', tabs: nextTabs, rightIds: right, active, activeLeft, activeRight })
      restored.current = true
    })
  }, [])

  // S-11: persist the arrangement (debounced) so the next visit restores it.
  // Merge over a FRESH prefs read — a stale snapshot would clobber keys other
  // writers (future stories, other windows) put there; if the read fails,
  // skip this persist rather than erase anything. A max-wait keeps rapid-fire
  // changes (closing tabs one by one, SSE churn) from starving the debounce —
  // each change cancels the pending timer, so without it the last persisted
  // state can be arbitrarily stale.
  const firstPendingPersist = useRef<number | null>(null)
  const lastPrefs = useRef<Record<string, unknown>>({}) // last doc we read — pagehide merge base
  useEffect(() => {
    if (!restored.current) return
    firstPendingPersist.current ??= Date.now()
    const overdue = Date.now() - firstPendingPersist.current > PERSIST_MAX_WAIT_MS
    const t = setTimeout(async () => {
      firstPendingPersist.current = null
      const layout = serializeLayout(
        stage.tabs.map(tab => ({ id: tab.id, descriptor: descriptorOf(tab) })),
        stage.rightIds,
        stage.activeTab,
        stage.activeLeft,
        stage.activeRight,
      )
      // merge, don't replace: a project whose tabs were closed keeps its last
      // arrangement — that's what "restores on next visit" (S-11) means
      layout.projects = { ...savedProjects.current, ...layout.projects }
      savedProjects.current = layout.projects
      layout.splitRatio = splitRatioRef.current // S-80
      await persistPrefs({ layout })
    }, overdue ? 0 : PERSIST_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [stage, sessions, splitRatio]) // sessions: meta for session-tab descriptors

  // S-11: closing/reloading inside the debounce window must not lose the
  // arrangement — pagehide sends a final keepalive PUT (merged over the last
  // prefs we saw; no time for a fresh read on the way out).
  useEffect(() => {
    const flush = () => {
      if (!restored.current) return
      const st = stageRef.current
      const layout = serializeLayout(
        st.tabs.map(tab => ({ id: tab.id, descriptor: descriptorOf(tab) })),
        st.rightIds, st.activeTab, st.activeLeft, st.activeRight,
      )
      layout.projects = { ...savedProjects.current, ...layout.projects }
      layout.splitRatio = splitRatioRef.current // S-80
      void fetch('/api/prefs', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...lastPrefs.current, layout, theme: themeIdRef.current }),
        keepalive: true,
      }).catch(() => {})
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  const focusTab = (id: string) => dispatch({ type: 'focus', id })
  const openSession = (id: string) => {
    // ref-based: notification clicks and Alt+J run outside the render closure
    const s = sessionsRef.current.find(x => x.id === id)
    dispatch({ type: 'open', tab: s ? sessionTab(s) : { kind: 'session', id, title: id } })
  }
  openSessionRef.current = openSession
  // S-75: cycle focus through waiting sessions (statusbar click and Alt+J)
  jumpToWaitingRef.current = () => {
    const next = nextWaiting(sessionsRef.current, stageRef.current.activeTab)
    if (next) openSession(next.id)
  }
  // S-4: clicking a project opens its homepage as a tab.
  // S-11: revisiting it also reopens the project's saved sub-arrangement.
  const openProject = (p: ProjectInfo) => {
    dispatch({ type: 'open', tab: projectTab(p) })
    const saved = savedProjects.current[p.path]
    if (!saved) return
    const openDescriptors = [
      ...stage.tabs.map(descriptorOf),
      { kind: 'project', name: p.name, root: p.root, path: p.path } as TabDescriptor,
    ]
    const r = restoreProjectTabs(saved, openDescriptors, sessions)
    if (r.tabs.length === 0) return
    const byId = new Map(sessions.map(s => [s.id, s]))
    const tabs = r.tabs.map(rt => toTab(rt, byId))
    dispatch({
      type: 'openMany',
      tabs,
      rightIds: tabs.filter((_, i) => r.rightFlags[i]).map(t => t.id),
    })
  }
  const spawn = async (kind: SpawnKind, cwd?: string) => {
    try {
      const s = await spawnSession(kind, cwd)
      rememberSessions([s])
      dispatch({ type: 'open', tab: sessionTab(s) })
    } catch (e) {
      // S-83: failures toast with Retry — the tree slot keeps scan errors only
      pushToast(`spawn failed: ${String(e)}`, { action: { label: 'Retry', run: () => void spawn(kind, cwd) } })
    }
  }
  // S-12: open (or focus) a spec preview tab.
  const openPreview = (p: { name: string; root: ProjectInfo['root']; path: string }, file: string) =>
    dispatch({ type: 'open', tab: previewTab({ ...p, file }) })
  // S-13/S-86: a task run comes back as a session — register its meta (the
  // origin ref lets a dead placeholder respawn, S-7, and the View-log toast
  // find it) but do NOT open a tab: focus stays on the homepage (S-86).
  const registerTaskSession = (s: SessionInfo, task: TaskRef) => {
    rememberSessions([s])
    sessionMeta.current.set(s.id, { kind: s.kind, cwd: s.cwd, task })
  }
  // S-16: scaffold a new project in a visible terminal; the Overview refreshes
  // when it exits (see the scaffold-exit effect below).
  const scaffoldNames = useRef(new Map<string, string>()) // session id → project name
  const newProject = async (name: string, stack: string) => {
    try {
      const s = await scaffoldProject(name, stack)
      rememberSessions([s])
      scaffoldNames.current.set(s.id, name)
      dispatch({ type: 'open', tab: sessionTab(s) })
    } catch (e) {
      pushToast(`scaffold failed: ${String(e)}`, { action: { label: 'Retry', run: () => void newProject(name, stack) } })
    }
  }
  // S-16: when a scaffold session exits, the new project appears on the
  // Overview — and a toast offers the shortcut to its homepage (S-83 tone=ok).
  const prevStatuses = useRef(new Map<string, string>())
  useEffect(() => {
    for (const s of sessions) {
      if (s.kind === 'scaffold' && s.status === 'exited'
        && prevStatuses.current.get(s.id) !== 'exited') {
        const scaffolded = scaffoldNames.current.get(s.id)
        scaffoldNames.current.delete(s.id)
        getProjects().then(list => {
          setProjects(list)
          const p = scaffolded ? list.find(x => x.name === scaffolded) : undefined
          if (p) pushToast(`${p.name} scaffolded`, { tone: 'ok', action: { label: 'Open homepage →', run: () => openProject(p) } })
        }).catch(() => {})
      }
    }
    prevStatuses.current = new Map(sessions.map(s => [s.id, s.status]))
  }, [sessions])
  // S-7: the ONLY path that revives a dead session — an explicit click.
  // The one respawn shape (placeholder Respawn, menu Restart, footer R all
  // funnel here): task origins re-run through the tasks API (which
  // revalidates the task still exists), everything else respawns by
  // kind+cwd; the fresh session keeps its origin meta for the NEXT respawn.
  const spawnOf = async (rt: { kind: SpawnKind; cwd: string; task?: TaskRef }) => {
    const s = rt.task
      ? await runTask(rt.task.name, rt.task.root, rt.task.taskId)
      : await spawnSession(rt.kind, rt.cwd)
    rememberSessions([s])
    if (rt.task) sessionMeta.current.set(s.id, { kind: s.kind, cwd: s.cwd, task: rt.task })
    return s
  }
  // S-87: single-fire — the id disarms its button while the request flies.
  const [respawning, setRespawning] = useState<Set<string>>(new Set())
  const respawn = async (tab: Tab & { kind: 'placeholder' }) => {
    if (respawning.has(tab.id)) return
    setRespawning(prev => new Set(prev).add(tab.id))
    try {
      const s = await spawnOf({ kind: tab.spawnKind, cwd: tab.cwd, task: tab.task })
      dispatch({ type: 'replace', oldId: tab.id, tab: sessionTab(s) })
    } catch (e) {
      pushToast(`respawn failed: ${String(e)}`, { action: { label: 'Retry', run: () => void respawn(tab) } })
    } finally {
      setRespawning(prev => { const next = new Set(prev); next.delete(tab.id); return next })
    }
  }
  // S-85: the last 10 closed tabs, most recent on top
  const closedTabs = useRef<TabDescriptor[]>([])
  const closeTab = (id: string) => {
    const t = stageRef.current.tabs.find(x => x.id === id)
    if (t) closedTabs.current = pushClosed(closedTabs.current, descriptorOf(t))
    dispatch({ type: 'close', id })
  }
  // S-85: reopen through the placeholder restore path — a closed session
  // comes back as a confirm-to-respawn placeholder (S-7), never an auto-run
  const reopenClosed = () => {
    const { rest, top } = popClosed(closedTabs.current)
    closedTabs.current = rest
    if (!top) return
    const byId = new Map(sessionsRef.current.map(s => [s.id, s]))
    if (top.kind === 'session') {
      // a detached-but-alive session reattaches directly; a dead one comes
      // back as a confirm-to-respawn placeholder (S-7)
      const open = new Set(stageRef.current.tabs.map(t => t.id))
      const live = sessionsRef.current.find(s =>
        s.status !== 'exited' && s.kind === top.spawnKind && s.cwd === top.cwd && !open.has(s.id))
      if (live) {
        dispatch({ type: 'open', tab: sessionTab(live) })
        return
      }
      dispatch({ type: 'open', tab: toTab({ kind: 'placeholder', spawnKind: top.spawnKind, cwd: top.cwd, task: top.task }, byId) })
      return
    }
    dispatch({ type: 'open', tab: toTab(top, byId) })
  }
  const reopenClosedRef = useRef(reopenClosed)
  reopenClosedRef.current = reopenClosed
  const splitRight = (id: string) => dispatch({ type: 'splitRight', id })
  const unsplit = (id: string) => dispatch({ type: 'unsplit', id })

  // S-71: the session context menu (tabs + tree rows) — rides the one
  // overlay slot, so S-63's no-stacking invariant covers it too.
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const openSessionMenu = (id: string, x: number, y: number) => {
    setMenu({ id, x, y })
    setOverlay('session-menu')
  }
  // every menu action shares the same shell: close the overlay, run, surface
  // failures as toasts (S-83 — the tree slot keeps scan errors only)
  const menuAction = (fn: () => Promise<void>) => {
    setOverlay(null)
    fn().catch(e => pushToast(String(e)))
  }
  // S-70: kill = the session is gone for good — the tab goes with it
  const killFromMenu = (id: string) => menuAction(async () => {
    await killSession(id)
    closeTab(id)
  })
  // a fresh session of the same kind in the same cwd takes over the tab
  // (tasks re-run through the tasks API, like S-7) — shared by menu Restart
  // (S-71) and the exit footer's R (S-84)
  const respawnInto = async (oldId: string) => {
    const meta = sessionMeta.current.get(oldId)
    if (!meta) return
    try {
      const s = await spawnOf(meta)
      // the old tab may already be gone — a failed attempt closes it, and
      // the toast's Retry re-enters here; replace would be a silent no-op
      // that orphans the fresh session (standards-review finding)
      if (stageRef.current.tabs.some(t => t.id === oldId)) {
        dispatch({ type: 'replace', oldId, tab: sessionTab(s) })
      } else {
        dispatch({ type: 'open', tab: sessionTab(s) })
      }
    } catch (e) {
      closeTab(oldId) // don't leave a tab pointing at a dead session
      throw e
    }
  }
  // S-71: restart = kill, then respawn into the same tab
  const restartFromMenu = (id: string) => menuAction(async () => {
    if (!sessionMeta.current.has(id)) return
    await killSession(id)
    await respawnInto(id)
  })
  // S-84: the exit footer's R — the session already exited, no kill needed
  const rerunExited = (id: string) => {
    respawnInto(id).catch(e =>
      pushToast(`rerun failed: ${String(e)}`, { action: { label: 'Retry', run: () => rerunExited(id) } }))
  }
  // the SSE echo repaints every label / attached terminals reset via ws frame
  const renameFromMenu = (id: string, name: string) => menuAction(() => renameSession(id, name))
  const clearFromMenu = (id: string) => menuAction(async () => { await clearSession(id) })
  // the menu targets a live registry entry — if the session vanishes while
  // the menu is up (kill elsewhere, retention sweep), close it rather than
  // leave an empty modal shell (review finding)
  useEffect(() => {
    if (overlay === 'session-menu' && menu && !sessions.some(s => s.id === menu.id)) setOverlay(null)
  }, [overlay, menu, sessions])

  // S-80 drag: pointer capture keeps the drag when the pointer leaves the
  // window (review finding); moves write pane styles directly and the React
  // state (and its persist) lands once, on release — a long drag is one PUT,
  // not one per max-wait window (review finding)
  const leftPaneRef = useRef<HTMLDivElement>(null)
  const rightPaneRef = useRef<HTMLDivElement>(null)
  const dragRatio = useRef<number | null>(null)
  const onDividerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRatio.current = splitRatioRef.current
  }
  const onDividerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRatio.current === null) return
    const rect = e.currentTarget.parentElement!.getBoundingClientRect()
    const r = Math.min(0.8, Math.max(0.2, (e.clientX - rect.left) / rect.width))
    dragRatio.current = r
    if (leftPaneRef.current) leftPaneRef.current.style.flex = `${r} 1 0px`
    if (rightPaneRef.current) rightPaneRef.current.style.flex = `${1 - r} 1 0px`
  }
  const onDividerUp = () => {
    if (dragRatio.current === null) return
    setSplitRatio(dragRatio.current)
    dragRatio.current = null
  }
  // keyboard resize — the ARIA separator pattern (review finding)
  const onDividerKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0
    if (step === 0) return
    e.preventDefault()
    setSplitRatio(r => Math.min(0.8, Math.max(0.2, r + step)))
  }
  const toggleCopyOnSelect = (on: boolean) => {
    setCopyOnSelect(on)
    void persistPrefs({ copyOnSelect: on })
  }

  // S-74: activity = output newer than the last time the session was on
  // screen. Visible sessions are continuously "seen"; the indicator can only
  // accrue while a session is hidden and clears the moment it shows.
  const seenAt = useRef(new Map<string, number>())
  const visibleIds = [stage.activeLeft, stage.activeRight].filter((x): x is string => x !== null)
  useEffect(() => {
    for (const id of visibleIds) seenAt.current.set(id, Date.now())
  }, [sessions, stage.activeLeft, stage.activeRight])
  const activityFor = (id: string): boolean => {
    const s = sessions.find(x => x.id === id)
    return s ? hasActivity(s, seenAt.current.get(id), visibleIds.includes(id)) : false
  }

  // S-81: the Alt bindings surface in the palette with their keys shown —
  // the rows run the same intents the window listener dispatches.
  useEffect(() => contributeActions(() => {
    const st = stageRef.current
    const order = [OVERVIEW, ...st.tabs.map(t => t.id)]
    return [
      { id: 'nav:overview', title: 'Go to Overview', binding: 'Alt+0', run: () => dispatch({ type: 'focus', id: OVERVIEW }) },
      { id: 'nav:next', title: 'Next tab', binding: 'Alt+→', run: () => dispatch({ type: 'focus', id: cycleTab(order, st.activeTab, 1) }) },
      { id: 'nav:prev', title: 'Previous tab', binding: 'Alt+←', run: () => dispatch({ type: 'focus', id: cycleTab(order, st.activeTab, -1) }) },
      ...(st.activeTab !== OVERVIEW
        ? [{ id: 'nav:close', title: 'Close tab', binding: 'Alt+W', run: () => closeTab(stageRef.current.activeTab) }]
        : []),
      { id: 'nav:waiting', title: 'Jump to waiting session', binding: 'Alt+J', run: () => jumpToWaitingRef.current() },
      // S-85/S-88: reopen + help ride the same registry
      { id: 'nav:reopen', title: 'Reopen closed tab', binding: 'Alt+T', run: () => reopenClosedRef.current() },
      { id: 'help', title: 'Help — shortcuts & status dots', binding: 'Ctrl+/', run: () => setOverlay('help') },
    ]
  }), [])

  // S-10/S-11: split actions live in the palette via the action registry.
  // Registered once; the target resolves through stageRef at BUILD and RUN
  // time — an effect-captured activeTab can be a paint behind the keyboard
  // (Ctrl+K straight after a focus change would split the previous tab).
  useEffect(() => contributeActions(() => {
    const st = stageRef.current
    if (st.activeTab === OVERVIEW) return []
    return st.rightIds.includes(st.activeTab)
      ? [{ id: 'split:left', title: 'Unsplit — move tab left', run: () => unsplit(stageRef.current.activeTab) }]
      : [{ id: 'split:right', title: 'Split — move tab right', run: () => splitRight(stageRef.current.activeTab) }]
  }), [])

  // S-14/S-15: one custom-theme list drives the panel AND the palette
  // actions (a boot-time-only ref would let the two diverge — reuse finding)
  const [customThemes, setCustomThemes] = useState<Theme[]>([])
  const customThemesRef = useRef<Theme[]>([])
  customThemesRef.current = customThemes
  const [themeId, setThemeId] = useState(DEFAULT_THEME)
  const themeName = themeId.replace(/^custom:/, '') // display name is derivable
  // the prefs writers read this ref, so EVERY write asserts the current
  // theme — a debounced layout write racing a theme pick can no longer
  // revert the key (spec-review finding)
  const themeIdRef = useRef(DEFAULT_THEME)
  themeIdRef.current = themeId
  const pickThemeLocal = (t: Theme, id: string) => {
    applyTheme(t)
    setThemeId(id)
    themeIdRef.current = id // state set is async; writers may read before re-render
  }
  /** The ONE fresh-read → merge → put sequence every prefs writer shares
   * (except the pagehide flush, which has no time for a fresh read). */
  const persistPrefs = async (patch: Record<string, unknown>) => {
    const fresh = await getPrefs().catch(() => null)
    if (fresh === null) return // skip rather than clobber; a later write catches up
    lastPrefs.current = { ...fresh, theme: themeIdRef.current, ...patch }
    await putPrefs(lastPrefs.current).catch(() => { /* best-effort */ })
  }
  // persisted as the namespaced id, so a custom theme sharing a preset's
  // name survives restarts as itself (judge finding)
  const pickTheme = async (t: Theme, id: string) => {
    pickThemeLocal(t, id)
    await persistPrefs({})
  }
  // S-10: the "switch theme" palette actions T-9 owed to this story — one
  // per known theme, plus the panel itself.
  useEffect(() => contributeActions(() => [
    { id: 'appearance', title: 'Appearance — theme panel', run: () => setOverlay('appearance') },
    ...PRESETS.map(t => ({
      id: `theme:${t.name}`,
      title: `Theme: ${t.name}`,
      run: () => void pickTheme(t, themeIdOf(t, false)),
    })),
    ...customThemesRef.current.map(t => ({
      id: `theme:${themeIdOf(t, true)}`,
      title: `Theme: ${t.name} (custom)`,
      run: () => void pickTheme(t, themeIdOf(t, true)),
    })),
  ]), [])

  // S-10/S-12/S-16: the palette actions T-9 owed to this story — spec preview
  // per tracked project, and the new-project flow.
  const projectsRef = useRef<ProjectInfo[]>([])
  projectsRef.current = projects ?? []
  useEffect(() => contributeActions(() => [
    {
      id: 'new-project',
      title: 'New project — scaffold with new-project.sh',
      run: () => {
        dispatch({ type: 'focus', id: OVERVIEW })
        setShowNewProject(true)
      },
    },
    ...projectsRef.current.filter(p => p.phase !== 'untracked').map(p => ({
      id: `preview:${p.path}`,
      title: `${p.name} — open spec preview`,
      run: () => openPreview(p, 'SPEC.md'),
    })),
  ]), [])
  const [showNewProject, setShowNewProject] = useState(false)

  // S-66: the strip scrolls, never clips — fade only the edge that actually
  // hides content, tracked per scroll position (classes toggled straight on
  // the node; no re-render churn). Review finding: a single always-on right
  // fade dimmed the last tab once scrolled fully right.
  const tabsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = tabsRef.current
    if (!el) return
    const check = () => {
      const max = el.scrollWidth - el.clientWidth
      el.classList.toggle('overflowing', max > 0)
      el.classList.toggle('fade-l', el.scrollLeft > 1)
      el.classList.toggle('fade-r', el.scrollLeft < max - 1)
    }
    check()
    const ro = new ResizeObserver(() => {
      check()
      // a resize can push the active tab out of view (S-66)
      el.querySelector('.tab.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    })
    ro.observe(el)
    el.addEventListener('scroll', check, { passive: true })
    return () => { ro.disconnect(); el.removeEventListener('scroll', check) }
  }, [stage.tabs])
  // S-66: the active tab stays in view when focus moves
  useEffect(() => {
    tabsRef.current?.querySelector('.tab.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [stage.activeTab])

  // S-67: strip-internal drag reorder — an insertion caret at the pointer-x
  // midpoint, then a reducer `reorder` on drop. The same drag can still leave
  // the strip and split via the stage-edge gesture below.
  const dragTab = useRef<string | null>(null)
  const [dropMark, setDropMark] = useState<{ id: string; after: boolean } | null>(null)
  const isAfter = (e: DragEvent, el: Element) => {
    const r = el.getBoundingClientRect()
    return e.clientX > r.left + r.width / 2
  }
  const onTabDragOver = (e: DragEvent, id: string) => {
    if (dragTab.current === null || dragTab.current === id) return
    if (!e.dataTransfer.types.includes('text/tab-id')) return
    e.preventDefault()
    setDropMark({ id, after: isAfter(e, e.currentTarget) })
  }
  const onTabDrop = (e: DragEvent, id: string) => {
    const src = e.dataTransfer.getData('text/tab-id')
    setDropMark(null)
    if (!src || src === id) return
    e.preventDefault()
    e.stopPropagation() // not a stage-edge split drop
    const ids = stageRef.current.tabs.map(t => t.id)
    const beforeId = isAfter(e, e.currentTarget) ? ids[ids.indexOf(id) + 1] ?? null : id
    dispatch({ type: 'reorder', id: src, beforeId })
  }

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

  const waiting = sessions.filter(s => s.status === 'waiting').length
  const live = sessions.filter(s => s.status !== 'exited').length
  const leftTabs = stage.tabs.filter(t => !stage.rightIds.includes(t.id))
  const rightTabs = stage.tabs.filter(t => stage.rightIds.includes(t.id))

  const paneView = (t: Tab, shownId: string | null) => {
    if (t.kind === 'session') {
      return (
        <TerminalView key={t.id} sessionId={t.id} active={t.id === shownId} copyOnSelect={copyOnSelect}
          onCloseTab={() => closeTab(t.id)} onRerun={() => rerunExited(t.id)} />
      )
    }
    if (t.kind === 'project') {
      return (
        <div key={t.id} className="ph-host" hidden={t.id !== shownId}>
          <ProjectHome
            name={t.name} root={t.root} ghConnected={ghUp} active={t.id === shownId}
            onSpawn={spawn}
            onOpenPreview={file => openPreview({ name: t.name, root: t.root, path: t.path }, file)}
            onTaskStarted={registerTaskSession}
            onViewLog={openSession}
          />
        </div>
      )
    }
    if (t.kind === 'preview') {
      return (
        <div key={t.id} className="ph-host" hidden={t.id !== shownId}>
          <Preview name={t.name} root={t.root} file={t.file} active={t.id === shownId} />
        </div>
      )
    }
    return (
      <div key={t.id} className="dead-host" hidden={t.id !== shownId} data-placeholder={t.id}>
        <div className="dead-card">
          <p>This <b>{productName(t.spawnKind)}</b> session in <span className="mono">{t.cwd}</span> died with the server.</p>
          <p className="dim">Nothing re-runs without your say-so.</p>
          {/* S-87: single-fire — disarmed while the respawn request flies */}
          <button className="btn btn-primary" disabled={respawning.has(t.id)} onClick={() => respawn(t)}>
            <Icon name="play" size={12} /> {respawning.has(t.id) ? 'Respawning…' : `Respawn ${productName(t.spawnKind)}`}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      {/* S-17: visible only in the installed PWA's window-controls-overlay mode */}
      <div className="titlebar">
        <span className="brand"><Icon name="home" size={12} /> Home Base</span>
        {waiting > 0 && <span className="warn">{waiting} waiting</span>}
      </div>
      <div className="shell">
        <div className="act">
          <button className={stage.activeTab === OVERVIEW ? 'on' : ''} title="Overview" aria-label="Overview"
            onClick={() => focusTab(OVERVIEW)}><Icon name="home" size={18} /></button>
          <button title="New terminal (~)" aria-label="New terminal (~)" onClick={() => spawn('bash')}>
            <Icon name="terminal" size={18} />
          </button>
          <button title="Appearance" aria-label="Appearance" onClick={() => setOverlay('appearance')}>
            <Icon name="palette" size={18} />
          </button>
          {/* S-88: shortcuts + dot legend */}
          <button className="spacer" title="Help (Ctrl+/)" aria-label="Help (Ctrl+/)"
            onClick={() => setOverlay('help')}>
            <Icon name="help" size={18} />
          </button>
        </div>

        <SessionTree
          sessions={sessions}
          projects={projects}
          error={error}
          activeTab={stage.activeTab}
          activityFor={activityFor}
          onOpenSession={openSession}
          onOpenProject={openProject}
          onSpawn={spawn}
          onSessionMenu={openSessionMenu}
        />

        <main className="stage">
          {/* S-69: tabs are divs, not buttons — the close control inside is a
              real <button> and nested buttons are invalid HTML. Keyboard
              parity: tabindex + Enter/Space activation. */}
          <div className="tabs" role="tablist" aria-label="Open tabs" ref={tabsRef}
            onDragLeave={e => {
              // the caret must not linger when the drag exits the strip
              // (review finding); moves between tabs stay inside currentTarget
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropMark(null)
            }}>
            <div role="tab" tabIndex={0} aria-selected={stage.activeTab === OVERVIEW}
              className={`tab${stage.activeTab === OVERVIEW ? ' on' : ''}`}
              onClick={() => focusTab(OVERVIEW)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); focusTab(OVERVIEW) } }}>
              <Icon name="home" /> Overview
            </div>
            {stage.tabs.map(t => {
              const session = t.kind === 'session' ? sessions.find(s => s.id === t.id) : undefined
              const st = session?.status
              // S-72/S-73: live sessions re-derive their label every render —
              // renames and OSC titles land without touching stage state
              const label = session ? labelFor(session) : t.title
              const mark = dropMark?.id === t.id ? (dropMark.after ? ' drop-after' : ' drop-before') : ''
              return (
                <div key={t.id} role="tab" tabIndex={0} aria-selected={t.id === stage.activeTab}
                  className={`tab${t.id === stage.activeTab ? ' on' : ''}${mark}`}
                  data-tab-id={t.id} data-session-id={t.kind === 'session' ? t.id : undefined}
                  draggable
                  onDragStart={e => { e.dataTransfer.setData('text/tab-id', t.id); dragTab.current = t.id }}
                  onDragEnd={() => { dragTab.current = null; setDropMark(null) }}
                  onDragOver={e => onTabDragOver(e, t.id)}
                  onDrop={e => onTabDrop(e, t.id)}
                  onClick={() => focusTab(t.id)}
                  onContextMenu={session ? e => {
                    // S-71: lifecycle menu — exited sessions too (Kill drops
                    // them from the registry, Restart revives; same as the
                    // tree rows — review finding on the inconsistency)
                    e.preventDefault()
                    openSessionMenu(t.id, e.clientX, e.clientY)
                  } : undefined}
                  onKeyDown={e => {
                    // keydown on the nested close button bubbles here — let its
                    // native Enter/Space activation through (review finding)
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); focusTab(t.id) }
                    // APG tabs: Delete closes — the keyboard path that doesn't
                    // depend on AT exposing the nested button (review finding).
                    // The focused element unmounts, so hand DOM focus to the
                    // tab the reducer selects once React has re-rendered —
                    // otherwise keyboard users land on <body> (judge finding)
                    if (e.key === 'Delete') {
                      e.preventDefault()
                      closeTab(t.id)
                      setTimeout(() => tabsRef.current?.querySelector<HTMLElement>('.tab.on')?.focus(), 0)
                    }
                  }}
                  onAuxClick={e => { if (e.button === 1) closeTab(t.id) }}>
                  {st && <StatusDot status={st} />}
                  {t.kind === 'placeholder' && <span className="dot" data-status="exited" />}
                  {t.kind === 'project' && <Icon name="home" />}
                  {t.kind === 'preview' && <Icon name="file-text" />}
                  {label}
                  {t.kind === 'session' && activityFor(t.id) && <ActivityDot />}
                  {/* S-71: for a live session the ✕ detaches — the session
                      keeps running (S-6); everything else just closes */}
                  <button className="x"
                    aria-label={session && st !== 'exited' ? `Detach ${label}` : `Close ${label}`}
                    title={session && st !== 'exited' ? 'Detach (session keeps running)' : undefined}
                    onClick={e => { e.stopPropagation(); closeTab(t.id) }}>
                    <Icon name="x" size={12} />
                  </button>
                </div>
              )
            })}
          </div>

          <div className="stage-body" onDragOver={onStageDragOver}
            onDragLeave={() => setDropHint(false)} onDrop={onStageDrop}>
            {/* S-80: proportional flex — the divider drags the ratio */}
            <div className="pane" ref={leftPaneRef}
              style={rightTabs.length > 0 ? { flex: `${splitRatio} 1 0px` } : undefined}>
              {stage.activeLeft === OVERVIEW && (
                <Overview
                  projects={projects}
                  sessions={sessions}
                  error={error}
                  ghConnected={ghUp}
                  onSpawn={spawn}
                  onOpenSession={openSession}
                  onOpenProject={openProject}
                  onNewProject={newProject}
                  newProjectOpen={showNewProject}
                  onNewProjectToggle={setShowNewProject}
                />
              )}
              {leftTabs.map(t => paneView(t, stage.activeLeft))}
            </div>
            {rightTabs.length > 0 && (
              <>
                <div className="split-divider" role="separator" aria-orientation="vertical"
                  aria-label="Resize split" tabIndex={0}
                  aria-valuenow={Math.round(splitRatio * 100)} aria-valuemin={20} aria-valuemax={80}
                  onPointerDown={onDividerDown} onPointerMove={onDividerMove}
                  onPointerUp={onDividerUp} onPointerCancel={onDividerUp}
                  onKeyDown={onDividerKey} />
                <div className="pane" ref={rightPaneRef} style={{ flex: `${1 - splitRatio} 1 0px` }}>
                  {rightTabs.map(t => paneView(t, stage.activeRight))}
                </div>
              </>
            )}
            {dropHint && <div className="drop-edge" />}
          </div>

          <div className="statusbar">
            <span className="ok"><span className="dot" data-status="running" /> {live} session{live === 1 ? '' : 's'}</span>
            {waiting > 0 && (
              // S-75: clickable — cycles focus through the waiting sessions
              <button className="warn needs-you" title="Jump to waiting session (Alt+J)"
                onClick={() => jumpToWaitingRef.current()}>
                <span className="dot" data-status="waiting" /> {waiting} waiting
              </button>
            )}
            {rightTabs.length > 0 && <span>split · 2 panes</span>}
            <span className="right">Ctrl+K · theme: {themeName.toLowerCase()}</span>
          </div>
        </main>

        {/* T-16 (S-63/S-64): both overlays share the one <dialog> host —
            Escape, backdrop click, and focus restore live there */}
        <ModalHost
          open={overlay}
          onClose={() => setOverlay(null)}
          label={overlay === 'appearance' ? 'Appearance'
            : overlay === 'session-menu' ? 'Session menu'
            : overlay === 'help' ? 'Help'
            : 'Command palette'}
        >
          {overlay === 'appearance' && (
            <Appearance
              custom={customThemes}
              onThemes={setCustomThemes}
              activeId={themeId}
              onPick={(t, id) => void pickTheme(t, id)}
              copyOnSelect={copyOnSelect}
              onCopyOnSelect={toggleCopyOnSelect}
            />
          )}
          {overlay === 'palette' && (
            <Palette
              actions={buildActions({
                projects: projects ?? [],
                sessions,
                onSpawn: spawn,
                onOpenProject: openProject,
                onOpenSession: openSession,
              })}
              onClose={() => setOverlay(null)}
            />
          )}
          {overlay === 'help' && <Help />}
          {overlay === 'session-menu' && menu && (() => {
            const s = sessions.find(x => x.id === menu.id)
            if (!s) return null // killed under the open menu — nothing to act on
            return (
              <SessionMenu
                session={s}
                pos={menu}
                onKill={() => killFromMenu(menu.id)}
                onRestart={() => restartFromMenu(menu.id)}
                onRename={name => renameFromMenu(menu.id, name)}
                onClear={() => clearFromMenu(menu.id)}
              />
            )
          })()}
        </ModalHost>
        {/* S-83: bottom-right failure/success toasts */}
        <Toasts />
      </div>
    </div>
  )
}
