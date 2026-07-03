// S-4 / S-21: the project-homepage endpoint aggregates specs artifacts, git
// history, and gh signals for one project. Fixtures are hermetic git repos;
// none has a GitHub remote, so every gh-sourced field must degrade per S-20.
import { beforeAll, describe, expect, it } from 'vitest'
import express from 'express'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import type http from 'node:http'
import { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { Config } from './config.js'
import { loadConfig } from './config.js'
import { createProjectsRouter, parseCiStatus, pickIssues, resolveProjectDir, scanHome } from './projects.js'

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
  git(dir, 'commit', '-q', '-m', 'first commit')
}

let cfg: Config
let app: string

beforeAll(() => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hbui-home-'))
  const projectsDir = path.join(root, 'projects')
  const homeBase = path.join(root, 'home-base')
  mkdirSync(projectsDir)
  initRepo(homeBase)

  // tracked project mid-execute with two commits
  app = path.join(projectsDir, 'app')
  initRepo(app)
  mkdirSync(path.join(app, 'specs'))
  writeFileSync(path.join(app, 'specs', 'stories.md'),
    '# Stories\n\n- [x] **T-1 — done**\n- [ ] **T-2 — pending story**\n')
  git(app, 'add', '.')
  git(app, 'commit', '-q', '-m', 'add stories')

  mkdirSync(path.join(projectsDir, 'plain-dir'))
  mkdirSync(path.join(projectsDir, '.hidden'))

  // a symlink pointing outside the scanned roots must never be served
  const outside = path.join(root, 'outside-repo')
  initRepo(outside)
  symlinkSync(outside, path.join(projectsDir, 'leak'))

  // name collision: ~/projects/home-base coexists with the home-base root
  mkdirSync(path.join(projectsDir, 'home-base'))

  cfg = { ...loadConfig({}), projectsDir, homeBase }
})

describe('S-4: scanHome aggregates everything the homepage tab shows', () => {
  it('S-4: project info, artifacts, and next story ride together', async () => {
    const h = await scanHome(app, cfg)
    expect(h.project).toMatchObject({
      name: 'app', branch: 'main', phase: 'execute', storiesDone: 1, storiesTotal: 2,
    })
    expect(h.artifacts).toMatchObject({
      stories: 'filled', nextStory: { id: 'T-2', title: 'pending story' },
    })
  })

  it('S-4: recent commits come from git log, newest first', async () => {
    const h = await scanHome(app, cfg)
    expect(h.commits.length).toBe(2)
    expect(h.commits[0]).toMatchObject({ subject: 'add stories' })
    expect(h.commits[1]).toMatchObject({ subject: 'first commit' })
    for (const c of h.commits) {
      expect(c.hash).toMatch(/^[0-9a-f]{7,}$/)
      expect(c.age.length).toBeGreaterThan(0)
    }
  })

  it('S-4/S-20: when gh cannot answer, issues and CI state are null', async () => {
    const h = await scanHome(app, cfg) // no GitHub remote → gh errors
    expect(h.issues).toBeNull()
    expect(h.ci).toBeNull()
  })

  it('S-21: a specs-less non-git dir still yields git state and empty history', async () => {
    const h = await scanHome(path.join(cfg.projectsDir, 'plain-dir'), cfg)
    expect(h.artifacts).toBeNull()
    expect(h.project).toMatchObject({ branch: null, dirty: false, phase: 'untracked' })
    expect(h.commits).toEqual([])
  })
})

describe('S-4: pickIssues merges the ready-label queries (triage-labels.md)', () => {
  const issues = (...numbers: number[]) =>
    JSON.stringify(numbers.map(number => ({ number, title: `t${number}` })))

  it('S-4: ready lists merge, dedupe, sort newest-first, cap at 5', () => {
    const picked = pickIssues([issues(8, 3, 1), issues(9, 8, 2, 12, 4)], issues(99))
    expect(picked?.curated).toBe(true)
    expect(picked?.list.map(i => i.number)).toEqual([12, 9, 8, 4, 3])
    expect(picked?.list[0]).toEqual({ number: 12, title: 't12' })
  })

  it('S-4: no ready-labeled issues → newest open fallback, marked uncurated', () => {
    expect(pickIssues([issues(), issues()], issues(7, 5))).toEqual({
      curated: false, list: [{ number: 7, title: 't7' }, { number: 5, title: 't5' }],
    })
  })

  it('S-4: a failed ready query does not sink a working fallback', () => {
    expect(pickIssues([null, 'garbage'], issues(3))?.list).toEqual([{ number: 3, title: 't3' }])
  })

  it('S-20: gh failure or garbage across the board → null', () => {
    expect(pickIssues([null, null], null)).toBeNull()
    expect(pickIssues([null], 'not json')).toBeNull()
  })
})

describe('S-4: parseCiStatus maps the combined-status payload to a chip state', () => {
  const payload = (state: string, total = 3) => JSON.stringify({ state, total_count: total })
  it('S-4: success → pass, failure/error → fail, pending → pending', () => {
    expect(parseCiStatus(payload('success'))).toBe('pass')
    expect(parseCiStatus(payload('failure'))).toBe('fail')
    expect(parseCiStatus(payload('error'))).toBe('fail')
    expect(parseCiStatus(payload('pending'))).toBe('pending')
  })
  it('S-4: zero statuses or garbage → null (chip renders as unknown)', () => {
    expect(parseCiStatus(payload('pending', 0))).toBeNull()
    expect(parseCiStatus('not json')).toBeNull()
    expect(parseCiStatus(null)).toBeNull()
  })
})

describe('S-4: GET /api/projects/:name serves exactly the scanned roots', () => {
  it('S-4: name resolution — home-base, project children; separators/hidden rejected', () => {
    expect(resolveProjectDir('home-base', cfg)).toBe(cfg.homeBase)
    expect(resolveProjectDir('app', cfg)).toBe(app)
    expect(resolveProjectDir('..', cfg)).toBeNull()
    expect(resolveProjectDir('.hidden', cfg)).toBeNull()
    expect(resolveProjectDir('a/b', cfg)).toBeNull()
    expect(resolveProjectDir('a\\b', cfg)).toBeNull()
    expect(resolveProjectDir('', cfg)).toBeNull()
  })

  it('S-4/S-2: ?root disambiguates the home-base name collision (judge finding)', () => {
    const child = path.join(cfg.projectsDir, 'home-base')
    expect(resolveProjectDir('home-base', cfg, 'projects')).toBe(child)
    expect(resolveProjectDir('home-base', cfg, 'home-base')).toBe(cfg.homeBase)
    expect(resolveProjectDir('app', cfg, 'home-base')).toBeNull()
  })

  it('S-12: spec files are served with content + mtime; traversal rejected', async () => {
    writeFileSync(path.join(app, 'specs', 'SPEC.md'), '# Spec\n\n- **S-1** — thing.\n')
    const server: http.Server = express().use('/api', createProjectsRouter(cfg)).listen(0, '127.0.0.1')
    await new Promise(r => server.once('listening', r))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      const ok = await fetch(`${base}/api/projects/app/spec/SPEC.md?root=projects`)
      expect(ok.status).toBe(200)
      const body = await ok.json()
      expect(body.content).toContain('- **S-1**')
      expect(typeof body.mtime).toBe('number')

      // S-12/S-50: the steady-state poll short-circuits — unchanged file
      // answers {mtime} without content; a stale `since` gets the full doc
      const same = await (await fetch(
        `${base}/api/projects/app/spec/SPEC.md?root=projects&since=${body.mtime}`)).json()
      expect(same).toEqual({ mtime: body.mtime })
      const stale = await (await fetch(
        `${base}/api/projects/app/spec/SPEC.md?root=projects&since=0`)).json()
      expect(stale.content).toContain('- **S-1**')

      expect((await fetch(`${base}/api/projects/app/spec/nope.md?root=projects`)).status).toBe(404)
      expect((await fetch(`${base}/api/projects/app/spec/%2e%2e%2fa.md?root=projects`)).status)
        .toBeGreaterThanOrEqual(400)
      expect((await fetch(`${base}/api/projects/app/spec/SPEC.txt?root=projects`)).status).toBe(400)

      // specs/ itself as a symlink must not disclose files outside the project
      // (judge finding: a final-component lstat misses a linked specs dir) —
      // and neither may a symlinked entry inside a real specs/
      const outside = mkdtempSync(path.join(os.tmpdir(), 'hbui-outside-'))
      writeFileSync(path.join(outside, 'secrets.md'), 'private notes')
      const evil = path.join(cfg.projectsDir, 'evil')
      mkdirSync(evil)
      symlinkSync(outside, path.join(evil, 'specs'))
      expect((await fetch(`${base}/api/projects/evil/spec/secrets.md?root=projects`)).status).toBe(404)
      symlinkSync(path.join(outside, 'secrets.md'), path.join(app, 'specs', 'linked.md'))
      expect((await fetch(`${base}/api/projects/app/spec/linked.md?root=projects`)).status).toBe(404)
    } finally { server.close() }
  })

  it('S-4/S-21: the route answers 200 for real projects, 400/404 otherwise', async () => {
    const server: http.Server = express().use('/api', createProjectsRouter(cfg)).listen(0, '127.0.0.1')
    await new Promise(r => server.once('listening', r))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      const ok = await fetch(`${base}/api/projects/app`)
      expect(ok.status).toBe(200)
      const h = await ok.json()
      expect(h.project.name).toBe('app')
      expect(h.artifacts.nextStory).toEqual({ id: 'T-2', title: 'pending story' })

      // S-21: untracked project still served
      expect((await fetch(`${base}/api/projects/plain-dir`)).status).toBe(200)

      // a symlink under ~/projects reaches outside the scanned roots → refused,
      // matching /api/projects, whose dirent scan already excludes symlinks
      expect((await fetch(`${base}/api/projects/leak`)).status).toBe(404)

      // collision: each root's home-base is reachable, and only via its root
      const asChild = await (await fetch(`${base}/api/projects/home-base?root=projects`)).json()
      expect(asChild.project.path).toBe(path.join(cfg.projectsDir, 'home-base'))
      const asRoot = await (await fetch(`${base}/api/projects/home-base?root=home-base`)).json()
      expect(asRoot.project.path).toBe(cfg.homeBase)
      expect((await fetch(`${base}/api/projects/app?root=bogus`)).status).toBe(400)

      expect((await fetch(`${base}/api/projects/.hidden`)).status).toBe(400)
      expect((await fetch(`${base}/api/projects/no-such-project`)).status).toBe(404)
      // a crafted name must not escape the scanned roots — percent-encoded so
      // the client can't normalize the traversal away. Express 5 may reject the
      // dotted segment before the handler (404); either way it is never served.
      expect((await fetch(`${base}/api/projects/%2e%2e`)).status).toBeGreaterThanOrEqual(400)
    } finally {
      server.close()
    }
  })
})
