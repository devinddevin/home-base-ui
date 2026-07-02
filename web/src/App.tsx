import { useEffect, useState } from 'react'
import { getProjects, getSessions, spawnSession, type ProjectInfo, type SpawnKind } from './api.js'
import TerminalView from './TerminalView.js'

interface Tab { sessionId: string; title: string }

const basename = (p: string) => p.split('/').filter(Boolean).at(-1) ?? p
const titleFor = (kind: SpawnKind, cwd: string) => `${kind} · ${basename(cwd)}`

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeTab, setActiveTab] = useState<string | null>(null)

  useEffect(() => {
    getProjects().then(setProjects).catch(e => setError(String(e)))
    // S-6: a reload reattaches to whatever is still running server-side.
    getSessions().then(sessions => {
      const running = sessions.filter(s => s.status === 'running')
      if (running.length === 0) return
      setTabs(t => [
        ...t,
        ...running
          .filter(s => !t.some(x => x.sessionId === s.id))
          .map(s => ({ sessionId: s.id, title: titleFor(s.kind, s.cwd) })),
      ])
      setActiveTab(a => a ?? running[0]!.id)
    }).catch(() => { /* sessions list is cosmetic at boot; terminals still work */ })
  }, [])

  const openTerminal = async (kind: SpawnKind, title: string, cwd?: string) => {
    try {
      const s = await spawnSession(kind, cwd)
      setTabs(t => [...t, { sessionId: s.id, title }])
      setActiveTab(s.id)
    } catch (e) {
      setError(String(e))
    }
  }
  const closeTab = (sessionId: string) => {
    setTabs(t => {
      const rest = t.filter(x => x.sessionId !== sessionId)
      if (activeTab === sessionId) setActiveTab(rest.length ? rest[rest.length - 1]!.sessionId : null)
      return rest
    })
  }

  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <nav style={{ width: 280, borderRight: '1px solid var(--border)', padding: 16, overflowY: 'auto' }}>
        <h1 style={{ color: 'var(--bright)', fontSize: 16, marginBottom: 12 }}>⌂ Home Base</h1>
        <button onClick={() => openTerminal('bash', titleFor('bash', '~'))} style={btn}>⬒ Terminal</button>
        {error && <p style={{ color: '#e5484d', fontSize: 12 }}>{error}</p>}
        {!projects && !error && <p style={{ color: 'var(--dim)' }}>Scanning…</p>}
        {projects?.map(p => (
          <div key={p.path} style={{
            background: 'var(--bg1)', border: '1px solid var(--border)',
            borderRadius: 10, padding: '8px 12px', marginTop: 8,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <strong style={{ color: 'var(--bright)', fontSize: 13 }}>{p.name}</strong>
              <span style={{ color: 'var(--accent)', fontSize: 10, textTransform: 'uppercase' }}>{p.phase}</span>
            </div>
            <div style={{ color: 'var(--dim)', fontSize: 11, margin: '2px 0 6px' }}>
              {p.branch ?? 'no git'}{p.dirty ? ' ●' : ''}{p.ahead ? ` · ${p.ahead}↑` : ''}
              {p.openIssues != null ? ` · ${p.openIssues} issues` : ' · —'}
            </div>
            <button onClick={() => openTerminal('claude', titleFor('claude', p.path), p.path)} style={btnSm}>✦ Claude</button>
            <button onClick={() => openTerminal('bash', titleFor('bash', p.path), p.path)} style={btnSm}>⬒ Shell</button>
          </div>
        ))}
      </nav>
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div style={{ display: 'flex', gap: 4, padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>
          {tabs.map(t => (
            <span key={t.sessionId} onClick={() => setActiveTab(t.sessionId)} style={{
              padding: '4px 10px', borderRadius: 7, fontSize: 12, cursor: 'pointer',
              background: t.sessionId === activeTab ? 'var(--bg1)' : 'transparent',
              border: `1px solid ${t.sessionId === activeTab ? 'var(--border)' : 'transparent'}`,
              color: t.sessionId === activeTab ? 'var(--bright)' : 'var(--dim)',
            }}>
              {t.title}
              <span onClick={e => { e.stopPropagation(); closeTab(t.sessionId) }} style={{ marginLeft: 8 }}>✕</span>
            </span>
          ))}
          {tabs.length === 0 && <span style={{ color: 'var(--dim)', fontSize: 12, padding: 4 }}>no terminals — open one on the left</span>}
        </div>
        <div style={{ flex: 1, position: 'relative' }}>
          {tabs.map(t => (
            <TerminalView key={t.sessionId} sessionId={t.sessionId} active={t.sessionId === activeTab} />
          ))}
        </div>
      </main>
    </div>
  )
}

const btn: React.CSSProperties = {
  width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)',
  background: 'var(--bg1)', color: 'var(--text)', cursor: 'pointer', textAlign: 'left',
}
const btnSm: React.CSSProperties = { ...btn, width: 'auto', padding: '3px 9px', fontSize: 11, marginRight: 6 }
