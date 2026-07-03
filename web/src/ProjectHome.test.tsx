// @vitest-environment jsdom
// T-20 homepage dashboard: S-90 (one CTA, labeled task sections, npm collapsed),
// S-87 (run buttons single-fire), S-86 (running keeps focus home — the panel
// only registers the session via onTaskStarted, no open-tab callback exists —
// and result rows show recency).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectHome as Home, ProjectInfo, SessionInfo, TaskWithRun } from './api.js'
import ProjectHome from './ProjectHome.js'
import { clearAllToasts } from './toasts.js'

const project: ProjectInfo = {
  name: 'alpha', path: '/p/alpha', root: 'projects', branch: null, dirty: false,
  ahead: null, lastCommitAge: null, openIssues: null, phase: 'untracked',
  storiesDone: null, storiesTotal: null,
}
const home: Home = { project, artifacts: null, ci: null, issues: null, commits: [] }
const session: SessionInfo = { id: 'ts-1', kind: 'task', cwd: '/p/alpha', status: 'running' }
const tasks: TaskWithRun[] = [
  {
    id: 'typecheck', title: 'typecheck', command: 'tsc', source: 'guardrails',
    lastRun: { exitCode: 0, durationMs: 3200, at: Date.now() - 5 * 60_000 },
  },
  { id: 'npm:dev', title: 'dev', command: 'npm run dev', source: 'npm', lastRun: null },
  { id: 'npm:foo', title: 'foo', command: 'npm run foo', source: 'npm', lastRun: null },
]

const json = (data: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) } as Response)

/** Model the three homepage fetches; returns the POST log for S-87 counts. */
const stubFetch = () => {
  const posts: string[] = []
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/tasks/alpha/run')) { posts.push(String(init?.body)); return json(session) }
    if (url.includes('/api/tasks/alpha')) return json({ tasks })
    if (url.includes('/api/projects/alpha')) return json(home)
    throw new Error(`ProjectHome fetch stub: unmodeled URL ${url}`)
  }))
  return posts
}

const renderHome = () => {
  const posts = stubFetch()
  const onTaskStarted = vi.fn()
  render(
    <ProjectHome
      name="alpha" root="projects" ghConnected={false} active
      onSpawn={() => {}} onOpenPreview={() => {}}
      onTaskStarted={onTaskStarted} onViewLog={() => {}}
    />,
  )
  return { posts, onTaskStarted }
}

afterEach(() => {
  cleanup()
  clearAllToasts()
  vi.unstubAllGlobals()
})

describe('T-20 project homepage dashboard', () => {
  it('S-90: untracked shows exactly one scaffold CTA — the pipeline only states it', async () => {
    renderHome()
    await screen.findByText('Scaffold with Claude')
    const scaffoldButtons = screen.getAllByRole('button')
      .filter(b => /scaffold/i.test(b.textContent ?? ''))
    expect(scaffoldButtons).toHaveLength(1)
    const pipe = document.querySelector('.ph-untracked')!
    expect(pipe.textContent).toContain('the next action below scaffolds it')
    expect(pipe.querySelector('button')).toBeNull()
  })

  it('S-90: task sources are labeled, npm scripts collapsed behind a count', async () => {
    renderHome()
    await screen.findByText('Guardrails checks')
    const npm = document.querySelector<HTMLDetailsElement>('details.ph-npm')!
    expect(npm.open).toBe(false)
    expect(npm.querySelector('summary')!.textContent).toBe('npm scripts (2)')
  })

  it('S-86/S-87: run fires once, row goes pending, session registers without a tab', async () => {
    const { posts, onTaskStarted } = renderHome()
    const btn = await screen.findByRole('button', { name: 'Run typecheck' })
    fireEvent.click(btn)
    await waitFor(() => expect(onTaskStarted).toHaveBeenCalledWith(
      session, { name: 'alpha', root: 'projects', taskId: 'typecheck' },
    ))
    // S-87: the row disarms while pending; a second click issues no second POST
    expect((btn as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(btn)
    expect(posts).toHaveLength(1)
    expect(screen.getByText('running…')).toBeTruthy()
  })

  it('S-86: a finished run shows exit, duration, and recency', async () => {
    renderHome()
    await screen.findByText('Guardrails checks')
    const row = document.querySelector('[data-task-id="typecheck"]')!
    expect(row.textContent).toContain('✓')
    expect(row.textContent).toContain('3.2s')
    expect(row.textContent).toContain('5m ago')
  })
})
