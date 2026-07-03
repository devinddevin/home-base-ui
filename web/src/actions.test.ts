// S-10: the palette is fed by an action registry — projects, sessions, and
// registered actions; later stories contribute theirs into the registry.
import { describe, expect, it } from 'vitest'
import type { ProjectInfo, SessionInfo } from './api.js'
import { buildActions, contributeActions } from './actions.js'

const project = (name: string): ProjectInfo => ({
  name, path: `/p/${name}`, root: 'projects', branch: 'main', dirty: false,
  ahead: null, lastCommitAge: null, openIssues: null, phase: 'execute',
  storiesDone: 0, storiesTotal: 1,
})
const session = (id: string, status: SessionInfo['status'] = 'running'): SessionInfo =>
  ({ id, kind: 'claude', cwd: '/p/alpha', status })

const deps = (over: Partial<Parameters<typeof buildActions>[0]> = {}) => ({
  projects: [project('alpha'), project('beta')],
  sessions: [session('s1'), session('dead', 'exited')],
  onSpawn: () => {},
  onOpenProject: () => {},
  onOpenSession: () => {},
  ...over,
})

describe('S-10: buildActions composes the palette entries', () => {
  it('S-10: every project contributes open / terminal / claude actions', () => {
    const titles = buildActions(deps()).map(a => a.title)
    expect(titles).toContain('alpha — open homepage')
    expect(titles).toContain('alpha — new terminal')
    expect(titles).toContain('alpha — launch Claude')
    expect(titles).toContain('beta — open homepage')
  })

  it('S-10: live sessions are jump targets; exited ones are not listed', () => {
    const titles = buildActions(deps()).map(a => a.title)
    expect(titles.some(t => t.includes('Claude Code · alpha'))).toBe(true)
    expect(buildActions(deps()).some(a => a.id === 'session:dead')).toBe(false)
  })

  it('S-10: actions wire through to the shell handlers', () => {
    const calls: string[] = []
    const acts = buildActions(deps({
      onSpawn: (k, cwd) => calls.push(`spawn:${k}:${cwd}`),
      onOpenProject: p => calls.push(`open:${p.name}`),
      onOpenSession: id => calls.push(`focus:${id}`),
    }))
    acts.find(a => a.title === 'alpha — new terminal')!.run()
    acts.find(a => a.title === 'alpha — open homepage')!.run()
    acts.find(a => a.id === 'session:s1')!.run()
    expect(calls).toEqual(['spawn:bash:/p/alpha', 'open:alpha', 'focus:s1'])
  })

  it('S-10: later stories register contributors into the registry', () => {
    const un = contributeActions(() => [{ id: 'x:theme', title: 'Switch theme', run: () => {} }])
    try {
      expect(buildActions(deps()).some(a => a.id === 'x:theme')).toBe(true)
    } finally {
      un()
    }
    expect(buildActions(deps()).some(a => a.id === 'x:theme')).toBe(false)
  })
})
