// S-11: the layout arrangement persists via the prefs store and restores on
// next visit. S-52: the server's only filesystem writes land under
// ~/.config/home-base/cockpit/ — verified by spying on fs writes.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import express from 'express'
import fs from 'node:fs'
import { mkdtempSync } from 'node:fs'
import type http from 'node:http'
import { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { Config } from './config.js'
import { loadConfig } from './config.js'
import { createPrefsRouter } from './prefs.js'

let cfg: Config

beforeAll(() => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hbui-prefs-'))
  cfg = { ...loadConfig({}), configDir: path.join(root, 'cockpit') } // not yet created
})

afterEach(() => vi.restoreAllMocks())

async function boot(c: Config = cfg): Promise<{ base: string; server: http.Server }> {
  const server = express().use(express.json()).use('/api', createPrefsRouter(c)).listen(0, '127.0.0.1')
  await new Promise(r => server.once('listening', r))
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }
}

describe('S-11/S-7: prefs round-trip the saved layout', () => {
  it('S-11: PUT then GET returns the same document, across router instances', async () => {
    const { base, server } = await boot()
    try {
      const doc = { layout: { tabs: [{ kind: 'session', spawnKind: 'bash', cwd: '/home' }], right: [0], active: 0 } }
      const put = await fetch(`${base}/api/prefs`, {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(doc),
      })
      expect(put.status).toBe(200)
      expect(await (await fetch(`${base}/api/prefs`)).json()).toEqual(doc)
    } finally { server.close() }

    // a fresh router (≈ server restart) reads the same document back (S-7)
    const again = await boot()
    try {
      const got = await (await fetch(`${again.base}/api/prefs`)).json()
      expect(got.layout.right).toEqual([0])
    } finally { again.server.close() }
  })

  it('S-11: no prefs file yet → empty object, not an error', async () => {
    const fresh = { ...cfg, configDir: path.join(mkdtempSync(path.join(os.tmpdir(), 'hbui-prefs2-')), 'nope') }
    const { base, server } = await boot(fresh)
    try {
      const res = await fetch(`${base}/api/prefs`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({})
    } finally { server.close() }
  })

  it('S-11: a non-object body is rejected with 400', async () => {
    const { base, server } = await boot()
    try {
      for (const body of ['[1,2]', '"nope"', 'null']) {
        const res = await fetch(`${base}/api/prefs`, {
          method: 'PUT', headers: { 'content-type': 'application/json' }, body,
        })
        expect(res.status).toBe(400)
      }
    } finally { server.close() }
  })
})

describe('S-52: every server fs write stays under the config dir', () => {
  it('S-52: writes observed during a PUT are jailed to configDir', async () => {
    // spies keep the real implementations — we only record the paths touched
    const spies = [
      vi.spyOn(fs.promises, 'writeFile'),
      vi.spyOn(fs.promises, 'mkdir'),
      vi.spyOn(fs.promises, 'rename'),
    ]
    const { base, server } = await boot()
    try {
      await fetch(`${base}/api/prefs`, {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"layout":{}}',
      })
      const paths = spies.flatMap(s => s.mock.calls.map(c => String(c[0])))
      expect(paths.length).toBeGreaterThan(0)
      for (const p of paths) expect(p.startsWith(cfg.configDir)).toBe(true)
    } finally { server.close() }
  })
})
