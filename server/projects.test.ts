import { beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Config } from './config.js'
import { loadConfig } from './config.js'
import { ghConnected, scanAll } from './projects.js'

function git(cwd: string, ...args: string[]) {
  execFileSync('git', args, { cwd, stdio: 'ignore' })
}

function initRepo(dir: string) {
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 't@t')
  git(dir, 'config', 'user.name', 't')
  writeFileSync(path.join(dir, 'a.txt'), 'a\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'init')
}

let cfg: Config

beforeAll(() => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hbui-projects-'))
  const projectsDir = path.join(root, 'projects')
  const homeBase = path.join(root, 'home-base')
  mkdirSync(projectsDir)
  initRepo(homeBase)

  initRepo(path.join(projectsDir, 'clean-repo'))

  initRepo(path.join(projectsDir, 'dirty-repo'))
  writeFileSync(path.join(projectsDir, 'dirty-repo', 'b.txt'), 'uncommitted\n')

  // repo with an upstream and one unpushed commit → ahead = 1
  const bare = path.join(root, 'origin.git')
  mkdirSync(bare)
  git(bare, 'init', '-q', '--bare', '-b', 'main')
  const aheadRepo = path.join(projectsDir, 'ahead-repo')
  initRepo(aheadRepo)
  git(aheadRepo, 'remote', 'add', 'origin', bare)
  git(aheadRepo, 'push', '-q', '-u', 'origin', 'main')
  writeFileSync(path.join(aheadRepo, 'c.txt'), 'c\n')
  git(aheadRepo, 'add', '.')
  git(aheadRepo, 'commit', '-q', '-m', 'unpushed')

  mkdirSync(path.join(projectsDir, 'plain-dir'))
  mkdirSync(path.join(projectsDir, '.hidden'))

  // tracked project mid-execute: 1 of 2 stories done → Overview card progress
  const storied = path.join(projectsDir, 'storied-repo')
  initRepo(storied)
  mkdirSync(path.join(storied, 'specs'))
  writeFileSync(path.join(storied, 'specs', 'stories.md'),
    '# Stories\n\n- [x] **T-1 — done**\n  - Covers: S-1\n- [ ] **T-2 — pending**\n')

  cfg = { ...loadConfig({}), projectsDir, homeBase }
})

describe('S-2: /api/projects returns every project with git state and phase', () => {
  it('S-2: lists home-base first, then every non-hidden projects dir, sorted', async () => {
    const all = await scanAll(cfg)
    expect(all.map(p => p.name)).toEqual([
      'home-base', 'ahead-repo', 'clean-repo', 'dirty-repo', 'plain-dir', 'storied-repo',
    ])
  })

  it('S-2/T-7: story progress rides along for tracked projects', async () => {
    const all = await scanAll(cfg)
    const byName = Object.fromEntries(all.map(p => [p.name, p]))
    expect(byName['storied-repo']).toMatchObject({
      phase: 'execute', storiesDone: 1, storiesTotal: 2,
    })
    expect(byName['plain-dir']).toMatchObject({ storiesDone: null, storiesTotal: null })
  })

  it('S-20: when gh cannot answer, issue counts are null and nothing else breaks', async () => {
    const all = await scanAll(cfg) // fixture repos have no GitHub remote → gh errors
    for (const p of all) expect(p.openIssues).toBeNull()
    const byName = Object.fromEntries(all.map(p => [p.name, p]))
    expect(byName['clean-repo']).toMatchObject({ branch: 'main', dirty: false })
  })

  it('S-20: a missing gh binary reports not-connected (no remote ≠ gh down)', async () => {
    expect(await ghConnected('/no/such/bin/gh')).toBe(false)
    expect(typeof await ghConnected()).toBe('boolean')
  })

  it('S-2: reports branch, dirty flag, ahead count, nullable issues, and a phase', async () => {
    const all = await scanAll(cfg)
    const byName = Object.fromEntries(all.map(p => [p.name, p]))

    expect(byName['clean-repo']).toMatchObject({ branch: 'main', dirty: false })
    expect(byName['dirty-repo']).toMatchObject({ branch: 'main', dirty: true })
    expect(byName['ahead-repo']).toMatchObject({ branch: 'main', ahead: 1 })
    expect(byName['clean-repo']!.ahead).toBeNull() // no upstream
    expect(byName['plain-dir']).toMatchObject({ branch: null, dirty: false, ahead: null })

    const phases = ['idea', 'design', 'spec', 'plan', 'execute', 'verify', 'untracked']
    for (const p of all) {
      const expectedPath =
        p.name === 'home-base' ? cfg.homeBase : path.join(cfg.projectsDir, p.name)
      expect(p.path).toBe(expectedPath)
      expect(p.openIssues).toBeNull() // gh has no remote to talk to here
      expect(phases).toContain(p.phase)
    }
  })

  it('S-2: a missing projects dir yields just the home-base entry, not an error', async () => {
    const all = await scanAll({ ...cfg, projectsDir: path.join(cfg.projectsDir, 'nope') })
    expect(all.map(p => p.name)).toEqual(['home-base'])
  })
})
