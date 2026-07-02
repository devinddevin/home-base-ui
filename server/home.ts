/** S-4 / S-21: one response with everything the project-homepage tab shows —
 * project scan, per-artifact pipeline detail, recent commits, and the
 * gh-sourced extras (ready issues, CI state) which are null whenever gh
 * cannot answer, per S-20. */
import { Router } from 'express'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import { analyzeArtifacts } from './phase.js'
import { scanProject } from './projects.js'
import type { CiState, IssueRef, ProjectHome } from './types.js'

const run = promisify(execFile)

const sh = async (cmd: string, args: string[], cwd: string): Promise<string | null> => {
  try { return (await run(cmd, args, { cwd, timeout: 8000 })).stdout } catch { return null }
}

/** GitHub combined-status → chip state; null = nothing to show. */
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

/** The endpoint serves exactly the roots `/api/projects` scans — home-base and
 * non-hidden direct children of the projects dir. Anything else → null. */
export function homePathJail(p: string, cfg: Config): string | null {
  const r = path.resolve(p)
  if (r === path.resolve(cfg.homeBase)) return r
  if (path.dirname(r) === path.resolve(cfg.projectsDir) && !path.basename(r).startsWith('.')) return r
  return null
}

const FS = '' // ASCII unit separator — cannot appear in a commit subject

export async function scanHome(dir: string, cfg: Config = CONFIG): Promise<ProjectHome> {
  const [project, artifacts, logOut] = await Promise.all([
    scanProject(dir, cfg),
    analyzeArtifacts(dir, path.join(cfg.homeBase, 'templates', 'specs')),
    sh('git', ['log', '-8', `--format=%h${FS}%s${FS}%cr`], dir),
  ])
  const commits = (logOut ?? '').split('\n').filter(Boolean).map(l => {
    const [hash = '', subject = '', age = ''] = l.split(FS)
    return { hash, subject, age }
  })

  let readyIssues: IssueRef[] | null = null
  let ci: CiState | null = null
  if (project.branch !== null) {
    const [issuesOut, statusOut] = await Promise.all([
      sh('gh', ['issue', 'list', '--json', 'number,title', '--limit', '5'], dir),
      sh('gh', ['api', `repos/{owner}/{repo}/commits/${encodeURIComponent(project.branch)}/status`], dir),
    ])
    if (issuesOut !== null) {
      try { readyIssues = JSON.parse(issuesOut) } catch { /* stays null */ }
    }
    ci = parseCiStatus(statusOut)
  }
  return { project, artifacts, ci, readyIssues, commits }
}

export function createHomeRouter(cfg: Config = CONFIG): Router {
  const router = Router()
  router.get('/projects/home', async (req, res) => {
    const p = req.query.path
    const dir = typeof p === 'string' ? homePathJail(p, cfg) : null
    if (dir === null) {
      res.status(400).json({ error: 'path must be a scanned project root' })
      return
    }
    try {
      if (!(await fs.stat(dir)).isDirectory()) throw new Error('not a directory')
    } catch {
      res.status(404).json({ error: 'no such project' })
      return
    }
    res.json(await scanHome(dir, cfg))
  })
  return router
}
