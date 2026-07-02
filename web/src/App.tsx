import { useEffect, useState } from 'react'
import { getProjects, type ProjectInfo } from './api.js'

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getProjects().then(setProjects).catch(e => setError(String(e)))
  }, [])

  return (
    <main style={{ maxWidth: 640, margin: '48px auto', padding: '0 16px' }}>
      <h1 style={{ color: 'var(--bright)', fontSize: 20, marginBottom: 16 }}>⌂ Home Base</h1>
      {error && <p style={{ color: '#e5484d' }}>{error}</p>}
      {!projects && !error && <p style={{ color: 'var(--dim)' }}>Scanning projects…</p>}
      {projects?.map(p => (
        <div key={p.path} style={{
          background: 'var(--bg1)', border: '1px solid var(--border)',
          borderRadius: 10, padding: '10px 14px', marginBottom: 8,
          display: 'flex', gap: 12, alignItems: 'baseline',
        }}>
          <strong style={{ color: 'var(--bright)' }}>{p.name}</strong>
          <span style={{ color: 'var(--dim)', fontSize: 12 }}>
            {p.branch ?? 'no git'}
            {p.dirty ? ' ●' : ''}
            {p.ahead ? ` · ${p.ahead}↑` : ''}
            {p.openIssues != null ? ` · ${p.openIssues} issues` : ''}
            {p.lastCommitAge ? ` · ${p.lastCommitAge}` : ''}
          </span>
          <span style={{ marginLeft: 'auto', color: 'var(--accent)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em' }}>
            {p.phase}
          </span>
        </div>
      ))}
    </main>
  )
}
