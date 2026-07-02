import { useEffect, useState, type ReactNode } from 'react'
import {
  getProjectHome, PHASES,
  type ArtifactState, type Phase, type ProjectHome as Home, type SpawnKind,
} from './api.js'
import { nextActionFor } from './nextAction.js'
import { ProjectMeta } from './ProjectBits.js'

interface Props {
  path: string
  ghConnected: boolean
  onSpawn: (kind: SpawnKind, cwd: string) => void
}

const artifactRow = (file: string, state: ArtifactState) =>
  state === 'missing' ? null : (
    <span key={file} className={state === 'filled' ? 'ok' : ''}>
      {file} {state === 'filled' ? '✓' : '…'}
    </span>
  )

/** S-4: per-phase artifact evidence inside each pipeline segment. */
function artifactsFor(phase: Phase, h: Home): ReactNode[] {
  const a = h.artifacts
  if (!a) return []
  const { storiesDone: done, storiesTotal: total } = h.project
  switch (phase) {
    case 'idea': return [artifactRow('PRD.md', a.prd)]
    case 'design': return [artifactRow('architecture.md', a.architecture)]
    case 'spec': return a.specCount > 0
      ? [<span key="s" className="ok">{a.specCount} S-n ✓</span>]
      : [artifactRow('SPEC.md', a.spec)]
    case 'plan': return total != null
      ? [<span key="t" className="ok">{total} T-n ✓</span>]
      : [artifactRow('stories.md', a.stories)]
    case 'execute': return [
      a.nextStory ? <span key="n">{a.nextStory.split(' — ')[0]} next</span> : null,
      total != null ? <span key="p">{done}/{total} done</span> : null,
    ]
    case 'verify': return [
      total != null && done === total ? <span key="v" className="ok">stories {done}/{total} ✓</span> : null,
    ]
    default: return []
  }
}

const CI_CHIP: Record<string, { text: string; cls: string }> = {
  pass: { text: 'CI ✓', cls: ' ok' },
  fail: { text: 'CI ✗', cls: ' bad' },
  pending: { text: 'CI …', cls: '' },
}

export default function ProjectHome({ path, ghConnected, onSpawn }: Props) {
  const [home, setHome] = useState<Home | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getProjectHome(path).then(setHome).catch(e => setError(String(e)))
  }, [path])

  if (error) return <div className="ph-wrap"><p className="err">{error}</p></div>
  if (!home) return <div className="ph-wrap"><p style={{ color: 'var(--dim)' }}>Scanning…</p></div>

  const { project: p, artifacts, ci, readyIssues, commits } = home
  const at = p.phase === 'untracked' ? -1 : PHASES.indexOf(p.phase)
  const action = nextActionFor(p.phase, artifacts?.nextStory ?? null)
  const ciChip = ci ? CI_CHIP[ci] : null

  return (
    <div className="ph-wrap" data-phase={p.phase}>
      <div className="ph-hero">
        <span className="nm">{p.name}</span>
        <span className="mono ph-path">{p.path}</span>
        <div className="chips">
          <span className="chip mono"><ProjectMeta p={p} /></span>
          <span className="chip">issues {p.openIssues ?? '—'}</span>
          {ciChip && <span className={`chip${ciChip.cls}`}>{ciChip.text}</span>}
        </div>
      </div>

      {artifacts ? (
        <div className="ph-pipe">
          {PHASES.map((ph, i) => (
            <div key={ph} className={`ph-ph${i < at ? ' done' : i === at ? ' cur' : ''}`} data-ph={ph}>
              <span className="t">{i < at ? <span className="chk">✓ </span> : i === at ? '▶ ' : ''}{ph}</span>
              <div className="ph-art">{artifactsFor(ph, home)}</div>
            </div>
          ))}
        </div>
      ) : (
        // S-21: no specs/ — homepage still works, pipeline area says so
        <div className="ph-pipe">
          <div className="ph-ph cur ph-untracked">
            <span className="t">untracked</span>
            <div className="ph-art"><span>no specs/ directory yet — scaffold to join the pipeline</span></div>
          </div>
        </div>
      )}

      <div className="ph-next">
        <div className="ph-cta">
          <div className="k">Next action</div>
          <div className="v">{action.label}</div>
          <button className="b" onClick={() => onSpawn(action.kind, p.path)}>▶ Continue with Claude</button>
          <button className="alt" onClick={() => onSpawn('bash', p.path)}>or: open terminal</button>
        </div>
        <div className="ph-col">
          <div className="k">Ready issues</div>
          {!ghConnected && <div className="ph-row muted">GitHub not connected</div>}
          {ghConnected && readyIssues === null && <div className="ph-row muted">no GitHub remote</div>}
          {readyIssues !== null && readyIssues.length === 0 && <div className="ph-row muted">none open</div>}
          {readyIssues?.map(i => (
            <div key={i.number} className="ph-row"><span className="id">#{i.number}</span> {i.title}</div>
          ))}
        </div>
        <div className="ph-col">
          <div className="k">Recent commits</div>
          {commits.length === 0 && <div className="ph-row muted">no git history</div>}
          {commits.slice(0, 5).map(c => (
            <div key={c.hash} className="ph-row" title={c.hash}>
              <span className="id mono">{c.hash}</span> {c.subject} <span className="muted">· {c.age}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
