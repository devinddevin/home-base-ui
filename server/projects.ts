import { Router, type Response } from 'express'
import { execFile } from 'node:child_process'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import { analyzeArtifacts, analyzeSpecs } from './phase.js'
import type { CiState, IssueRef, ProjectHome, ProjectInfo, ProjectIssues, ProjectRoot } from './types.js'
import { PROJECT_NAME_RE, STACKS } from './types.js'

const run = promisify(execFile)

export function validateNewProject(name: unknown, stack: unknown): string | null {
  if (typeof name !== 'string' || !PROJECT_NAME_RE.test(name))
    return 'name must be lowercase letters/digits/hyphens (max 50)'
  if (typeof stack !== 'string' || !(STACKS as readonly string[]).includes(stack))
    return `stack must be one of: ${STACKS.join(', ')}`
  return null
}

async function git(cwd: string, ...args: string[]): Promise<string | null> {
  try { return (await run('git', args, { cwd })).stdout.trim() } catch { return null }
}

async function gh(cwd: string, ...args: string[]): Promise<string | null> {
  try { return (await run('gh', args, { cwd, timeout: 8000 })).stdout } catch { return null }
}

export async function scanProject(
  dir: string, cfg: Config = CONFIG, withIssues = true,
): Promise<ProjectInfo> {
  const [branch, status, age, aheadRaw, specsInfo] = await Promise.all([
    git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'),
    git(dir, 'status', '--porcelain'),
    git(dir, 'log', '-1', '--format=%cr'),
    git(dir, 'rev-list', '--count', '@{upstream}..HEAD'),
    analyzeSpecs(dir, path.join(cfg.homeBase, 'templates', 'specs')),
  ])
  let openIssues: number | null = null
  if (withIssues && branch !== null) {
    // -L 1000 keeps one cheap call; a personal repo past that cap shows 1000
    const out = await gh(dir, 'issue', 'list', '--json', 'number', '--limit', '1000')
    if (out !== null) { try { openIssues = JSON.parse(out).length } catch { /* null */ } }
  }
  return {
    name: path.basename(dir),
    path: dir,
    root: dir === cfg.homeBase ? 'home-base' : 'projects',
    branch,
    dirty: status !== null && status.length > 0,
    ahead: aheadRaw === null ? null : Number(aheadRaw),
    lastCommitAge: age,
    openIssues,
    ...specsInfo,
  }
}

/** S-50: `withIssues: false` skips the per-project `gh issue list` network
 * call (~600 ms each) — the Overview paints interactive from git-only data
 * and the issue chips fill in from a second, full scan (S-20 already renders
 * a null count as "—"). */
export async function scanAll(cfg: Config = CONFIG, withIssues = true): Promise<ProjectInfo[]> {
  let dirs: string[] = []
  try {
    dirs = (await readdir(cfg.projectsDir, { withFileTypes: true }))
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .map(e => path.join(cfg.projectsDir, e.name))
  } catch { /* ~/projects may not exist yet */ }
  return Promise.all([cfg.homeBase, ...dirs.sort()].map(d => scanProject(d, cfg, withIssues)))
}

/** S-20 needs "gh missing or unauthenticated" distinguished from a repo that
 * merely lacks a GitHub remote (both leave openIssues null). One auth probe
 * answers it; the binary path is injectable so tests can force the ENOENT case. */
export async function ghConnected(bin = 'gh'): Promise<boolean> {
  try {
    await run(bin, ['auth', 'status'], { timeout: 8000 })
    return true
  } catch {
    return false
  }
}

/** GitHub combined-status → CI chip state; null = nothing to show. Coupling:
 * this is the legacy statuses API — our guardrails workflow mirrors its job
 * result into a classic commit status; repos without such a mirror stay null
 * (architecture.md: CI signal). */
export function parseCiStatus(out: string | null): CiState | null {
  if (out === null) return null
  try {
    const { state, total_count } = JSON.parse(out) as { state?: string; total_count?: number }
    if (!total_count) return null
    if (state === 'success') return 'pass'
    if (state === 'failure' || state === 'error') return 'fail'
    if (state === 'pending') return 'pending'
    return null
  } catch { return null }
}

/** S-4: `GET /api/projects/:name` keys by project name (architecture.md:
 * Boundaries). Names are only unique per root, so `?root=` disambiguates
 * `~/projects/home-base` from `~/home-base`; without it, home-base wins —
 * scanAll lists it first for the same reason. Rejecting separators and
 * dot-prefixes keeps a crafted :name from escaping the scanned roots. */
export function resolveProjectDir(
  name: string, cfg: Config = CONFIG, root?: ProjectRoot,
): string | null {
  if (!/^[^./\\][^/\\]*$/.test(name)) return null
  const asHomeBase = name === path.basename(cfg.homeBase) ? cfg.homeBase : null
  if (root === 'home-base') return asHomeBase
  if (root === 'projects') return path.join(cfg.projectsDir, name)
  return asHomeBase ?? path.join(cfg.projectsDir, name)
}

/** Shared project-route resolution: validates ?root, resolves the name,
 * requires the directory to exist (lstat for ~/projects children — symlinked
 * entries are not scanned projects), and writes the 400/404 response itself.
 * Null means the response is already sent. One implementation so the four
 * routes can't drift on root/existence semantics. */
export async function requireProjectDir(
  name: string, rootRaw: unknown, res: Response, cfg: Config = CONFIG,
): Promise<string | null> {
  if (rootRaw !== undefined && rootRaw !== 'home-base' && rootRaw !== 'projects') {
    res.status(400).json({ error: 'root must be home-base or projects' })
    return null
  }
  const dir = resolveProjectDir(name, cfg, rootRaw as ProjectRoot | undefined)
  if (dir === null) {
    res.status(400).json({ error: 'invalid project name' })
    return null
  }
  try {
    const info = dir === cfg.homeBase ? await stat(dir) : await lstat(dir)
    if (!info.isDirectory()) throw new Error('not a directory')
  } catch {
    res.status(404).json({ error: 'no such project' })
    return null
  }
  return dir
}

export async function scanHome(dir: string, cfg: Config = CONFIG): Promise<ProjectHome> {
  const [project, artifacts, logOut] = await Promise.all([
    scanProject(dir, cfg),
    analyzeArtifacts(dir, path.join(cfg.homeBase, 'templates', 'specs')),
    // %x1f can technically appear inside a subject; the parse below rejoins.
    git(dir, 'log', '-8', '--format=%h\x1f%s\x1f%cr'),
  ])
  const commits = (logOut ?? '').split('\n').filter(Boolean).map(l => {
    const parts = l.split('\x1f')
    return {
      hash: parts[0] ?? '',
      subject: parts.slice(1, -1).join('\x1f'),
      age: parts.at(-1) ?? '',
    }
  })

  let issues: ProjectIssues | null = null
  let ci: CiState | null = null
  if (project.branch !== null) {
    // ready labels are queried directly — filtering a windowed list instead
    // would miss ready issues older than the window (judge finding)
    const [statusOut, allOut, ...readyOuts] = await Promise.all([
      gh(dir, 'api', `repos/{owner}/{repo}/commits/${encodeURIComponent(project.branch)}/status`),
      gh(dir, 'issue', 'list', '--json', 'number,title', '--limit', '5'),
      ...READY_LABELS.map(label =>
        gh(dir, 'issue', 'list', '--label', label, '--json', 'number,title', '--limit', '30')),
    ])
    issues = pickIssues(readyOuts, allOut)
    ci = parseCiStatus(statusOut)
  }
  return { project, artifacts, ci, issues, commits }
}

/** S-4 "ready issues": ready = the canonical triage labels from
 * docs/agents/triage-labels.md. Projects that don't label fall back to the
 * newest open issues, flagged uncurated so the UI titles the panel honestly. */
const READY_LABELS = ['ready-for-agent', 'ready-for-human']
export function pickIssues(
  readyOuts: Array<string | null>, allOut: string | null,
): ProjectIssues | null {
  const parse = (out: string | null): IssueRef[] | null => {
    if (out === null) return null
    try {
      return (JSON.parse(out) as IssueRef[]).map(({ number, title }) => ({ number, title }))
    } catch { return null }
  }
  const ready = new Map<number, IssueRef>()
  for (const out of readyOuts) for (const i of parse(out) ?? []) ready.set(i.number, i)
  if (ready.size > 0) {
    return {
      curated: true,
      list: [...ready.values()].sort((a, b) => b.number - a.number).slice(0, 5),
    }
  }
  const all = parse(allOut)
  return all === null ? null : { curated: false, list: all.slice(0, 5) }
}

export function createProjectsRouter(cfg: Config = CONFIG): Router {
  const router = Router()
  // S-50: ?issues=0 answers from git-only data (no gh network calls) so the
  // Overview can paint < 1 s; the client follows up with the full scan.
  router.get('/projects', async (req, res) => {
    res.json(await scanAll(cfg, req.query.issues !== '0'))
  })
  router.get('/gh', async (_req, res) => {
    res.json({ connected: await ghConnected() })
  })
  // S-12: serve one specs/*.md file for the preview tab; the client polls
  // mtime to re-render within the 2 s budget when the file changes on disk.
  // `?since=<mtime>` short-circuits the steady state: unchanged files answer
  // with a bare {mtime} after one stat instead of a full read every second.
  router.get('/projects/:name/spec/:file', async (req, res) => {
    const dir = await requireProjectDir(req.params.name, req.query.root, res, cfg)
    if (dir === null) return
    if (!/^[\w.-]+\.md$/.test(req.params.file)) {
      res.status(400).json({ error: 'invalid spec file name' })
      return
    }
    const file = path.join(dir, 'specs', req.params.file)
    try {
      // Realpath containment: `specs` itself or the entry could be a symlink
      // reaching outside the project (a final-component lstat misses a linked
      // specs dir — judge finding). The fully resolved target must live under
      // the project's real specs/ directory.
      const real = await realpath(file)
      const specsReal = path.join(await realpath(dir), 'specs')
      if (!real.startsWith(specsReal + path.sep)) throw new Error('escapes specs/')
      const info = await stat(real)
      if (req.query.since !== undefined && String(info.mtimeMs) === req.query.since) {
        res.json({ mtime: info.mtimeMs })
        return
      }
      res.json({ content: await readFile(real, 'utf8'), mtime: info.mtimeMs })
    } catch {
      res.status(404).json({ error: 'no such spec file' })
    }
  })

  router.get('/projects/:name', async (req, res) => {
    const dir = await requireProjectDir(req.params.name, req.query.root, res, cfg)
    if (dir === null) return
    res.json(await scanHome(dir, cfg))
  })
  return router
}

export const projectsRouter = createProjectsRouter()
