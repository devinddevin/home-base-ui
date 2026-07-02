import { Router } from 'express'
import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import { analyzeSpecs } from './phase.js'
import type { ProjectInfo } from './types.js'

const run = promisify(execFile)

export const STACKS = ['node-ts', 'python', 'rust', 'generic'] as const

export function validateNewProject(name: unknown, stack: unknown): string | null {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,49}$/.test(name))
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

export async function scanProject(dir: string, cfg: Config = CONFIG): Promise<ProjectInfo> {
  const [branch, status, age, aheadRaw, specsInfo] = await Promise.all([
    git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'),
    git(dir, 'status', '--porcelain'),
    git(dir, 'log', '-1', '--format=%cr'),
    git(dir, 'rev-list', '--count', '@{upstream}..HEAD'),
    analyzeSpecs(dir, path.join(cfg.homeBase, 'templates', 'specs')),
  ])
  let openIssues: number | null = null
  if (branch !== null) {
    // -L 1000 keeps one cheap call; a personal repo past that cap shows 1000
    const out = await gh(dir, 'issue', 'list', '--json', 'number', '--limit', '1000')
    if (out !== null) { try { openIssues = JSON.parse(out).length } catch { /* null */ } }
  }
  return {
    name: path.basename(dir),
    path: dir,
    branch,
    dirty: status !== null && status.length > 0,
    ahead: aheadRaw === null ? null : Number(aheadRaw),
    lastCommitAge: age,
    openIssues,
    ...specsInfo,
  }
}

export async function scanAll(cfg: Config = CONFIG): Promise<ProjectInfo[]> {
  let dirs: string[] = []
  try {
    dirs = (await readdir(cfg.projectsDir, { withFileTypes: true }))
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .map(e => path.join(cfg.projectsDir, e.name))
  } catch { /* ~/projects may not exist yet */ }
  return Promise.all([cfg.homeBase, ...dirs.sort()].map(d => scanProject(d, cfg)))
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

export const projectsRouter = Router()
projectsRouter.get('/projects', async (_req, res) => {
  res.json(await scanAll())
})
projectsRouter.get('/gh', async (_req, res) => {
  res.json({ connected: await ghConnected() })
})
