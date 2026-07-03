// S-13: a selected project lists its runnable tasks (guardrails.json commands
// + package.json scripts); running one opens a task terminal, and after exit
// the list carries that task's exit code and duration.
import { beforeAll, describe, expect, it } from 'vitest'
import express from 'express'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import type http from 'node:http'
import { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { Config } from './config.js'
import { loadConfig } from './config.js'
import { createTasksRouter, discoverTasks } from './tasks.js'

let cfg: Config
let app: string

beforeAll(() => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hbui-tasks-'))
  const projectsDir = path.join(root, 'projects')
  const homeBase = path.join(root, 'home-base')
  mkdirSync(homeBase, { recursive: true })
  app = path.join(projectsDir, 'app')
  mkdirSync(app, { recursive: true })
  writeFileSync(path.join(app, 'guardrails.json'), JSON.stringify({
    commands: { ok: 'true', fail: 'exit 3' },
  }))
  writeFileSync(path.join(app, 'package.json'), JSON.stringify({
    scripts: { hello: 'echo hi' },
  }))
  mkdirSync(path.join(projectsDir, 'plain-dir'))
  cfg = { ...loadConfig({}), projectsDir, homeBase, home: root }
})

async function boot(): Promise<{ base: string; server: http.Server }> {
  const server = express().use(express.json()).use('/api', createTasksRouter(cfg)).listen(0, '127.0.0.1')
  await new Promise(r => server.once('listening', r))
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }
}

describe('S-13: task discovery', () => {
  it('S-13: guardrails commands come first, then npm scripts', async () => {
    const tasks = await discoverTasks(app)
    expect(tasks.map(t => t.id)).toEqual(['guardrails:ok', 'guardrails:fail', 'npm:hello'])
    expect(tasks[0]).toMatchObject({ title: 'guardrails · ok', command: 'true', source: 'guardrails' })
    expect(tasks[2]).toMatchObject({ title: 'npm · hello', command: 'npm run hello', source: 'npm' })
  })

  it('S-13: npm script names with shell metacharacters are quoted, not interpolated', async () => {
    // the command runs through `bash -lc`; an unquoted name would execute
    // `touch …` as a second command (judge finding)
    const tricky = path.join(cfg.projectsDir, 'tricky')
    mkdirSync(tricky, { recursive: true })
    writeFileSync(path.join(tricky, 'package.json'), JSON.stringify({
      scripts: { 'safe; touch /tmp/hbui-pwned': 'echo safe', plain: 'echo hi' },
    }))
    expect((await discoverTasks(tricky)).map(t => t.command)).toEqual([
      "npm run 'safe; touch /tmp/hbui-pwned'", 'npm run plain',
    ])
  })

  it('S-13: a project without either file lists no tasks, not an error', async () => {
    expect(await discoverTasks(path.join(cfg.projectsDir, 'plain-dir'))).toEqual([])
  })

  it('S-13: malformed json degrades to no tasks from that source', async () => {
    const broken = path.join(cfg.projectsDir, 'broken')
    mkdirSync(broken, { recursive: true })
    writeFileSync(path.join(broken, 'guardrails.json'), 'not json')
    writeFileSync(path.join(broken, 'package.json'), JSON.stringify({ scripts: { x: 'true' } }))
    expect((await discoverTasks(broken)).map(t => t.id)).toEqual(['npm:x'])
  })
})

describe('S-13: running a task records exit code and duration', () => {
  it('S-13: run → task terminal session → exit code + duration on the list', async () => {
    const { base, server } = await boot()
    try {
      const run = await fetch(`${base}/api/tasks/app/run`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taskId: 'guardrails:fail' }),
      })
      expect(run.status).toBe(201)
      const { id } = await run.json()
      expect(typeof id).toBe('string') // a real session — the terminal is visible

      let lastRun: { exitCode: number | null; durationMs: number } | undefined
      for (let i = 0; i < 100 && !lastRun; i++) {
        const list = (await (await fetch(`${base}/api/tasks/app`)).json()).tasks
        lastRun = list.find((t: { id: string }) => t.id === 'guardrails:fail')?.lastRun
        if (!lastRun) await new Promise(r => setTimeout(r, 100))
      }
      expect(lastRun?.exitCode).toBe(3)
      expect(lastRun?.durationMs).toBeGreaterThanOrEqual(0)
    } finally { server.close() }
  })

  it('S-13: unknown task or project rejects cleanly', async () => {
    const { base, server } = await boot()
    try {
      expect((await fetch(`${base}/api/tasks/app/run`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taskId: 'nope' }),
      })).status).toBe(404)
      expect((await fetch(`${base}/api/tasks/no-such-project`)).status).toBe(404)
      expect((await fetch(`${base}/api/tasks/.hidden`)).status).toBe(400)
    } finally { server.close() }
  })
})
