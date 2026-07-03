/** S-13: runnable tasks per project — guardrails.json commands and
 * package.json scripts. Running one spawns a real task terminal through the
 * session registry; exits are recorded so the list shows each task's last
 * exit code and duration. Results are in-memory (no persistence promised). */
import { Router } from 'express'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.js'
import { CONFIG } from './config.js'
import { resolveProjectDirChecked } from './projects.js'
import { onSessionExit, spawnSessionProc } from './sessions.js'
import type { TaskDef, TaskResult } from './types.js'

const readJson = async (p: string): Promise<Record<string, unknown> | null> => {
  try {
    const doc: unknown = JSON.parse(await fs.readFile(p, 'utf8'))
    return typeof doc === 'object' && doc !== null ? doc as Record<string, unknown> : null
  } catch { return null }
}

const stringEntries = (o: unknown): Array<[string, string]> =>
  typeof o === 'object' && o !== null
    ? Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string')
    : []

export async function discoverTasks(dir: string): Promise<TaskDef[]> {
  const [guardrails, pkg] = await Promise.all([
    readJson(path.join(dir, 'guardrails.json')),
    readJson(path.join(dir, 'package.json')),
  ])
  return [
    ...stringEntries(guardrails?.commands).map(([name, command]): TaskDef => ({
      id: `guardrails:${name}`, title: `guardrails · ${name}`, command, source: 'guardrails',
    })),
    ...stringEntries(pkg?.scripts).map(([name]): TaskDef => ({
      // script names are data and run through `bash -lc`: a name with shell
      // metacharacters must be quoted or it executes as extra commands
      id: `npm:${name}`, title: `npm · ${name}`,
      command: `npm run ${/^[\w.:-]+$/.test(name) ? name : `'${name.replaceAll("'", String.raw`'\''`)}'`}`,
      source: 'npm',
    })),
  ]
}

const resultKey = (dir: string, taskId: string) => `${dir}\0${taskId}`

export function createTasksRouter(cfg: Config = CONFIG): Router {
  // per-router state: last result per `${dir}\0${taskId}`, pending runs by
  // session id — factory-scoped so routers don't share results. The exit
  // listener registered here lives for the process (routers have no dispose
  // hook); the per-router pending map keeps a stale test router's listener
  // inert, and onSessionExit returns an unsubscribe if that ever changes.
  const results = new Map<string, TaskResult>()
  const pending = new Map<string, { key: string; startedAt: number }>()
  onSessionExit(({ id, exitCode }) => {
    const run = pending.get(id)
    if (!run) return
    pending.delete(id)
    results.set(run.key, { exitCode, durationMs: Date.now() - run.startedAt, at: Date.now() })
  })
  const router = Router()

  router.get('/tasks/:name', async (req, res) => {
    const dir = await resolveProjectDirChecked(req.params.name, req.query.root, cfg)
    if ('status' in dir) {
      res.status(dir.status).json({ error: dir.error })
      return
    }
    const tasks = await discoverTasks(dir.path)
    res.json({
      tasks: tasks.map(t => ({ ...t, lastRun: results.get(resultKey(dir.path, t.id)) ?? null })),
    })
  })

  router.post('/tasks/:name/run', async (req, res) => {
    const dir = await resolveProjectDirChecked(req.params.name, req.query.root, cfg)
    if ('status' in dir) {
      res.status(dir.status).json({ error: dir.error })
      return
    }
    const task = (await discoverTasks(dir.path)).find(t => t.id === req.body?.taskId)
    if (!task) {
      res.status(404).json({ error: 'no such task' })
      return
    }
    const spawned = spawnSessionProc({ kind: 'task', cwd: dir.path, command: task.command }, cfg)
    if ('error' in spawned) {
      res.status(400).json({ error: spawned.error })
      return
    }
    pending.set(spawned.session.id, { key: resultKey(dir.path, task.id), startedAt: Date.now() })
    res.status(201).json(spawned.session)
  })

  return router
}
