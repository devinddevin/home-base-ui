/** The ONLY module that writes to disk (S-52; enforced by the eslint jail in
 * eslint.config.js). Everything lands under cfg.configDir —
 * ~/.config/home-base/cockpit/ by default. */
import { Router } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import type { Config } from './config.js'
import { CONFIG } from './config.js'

const prefsPath = (cfg: Config) => path.join(cfg.configDir, 'prefs.json')

export async function readPrefs(cfg: Config = CONFIG): Promise<Record<string, unknown>> {
  try {
    const doc: unknown = JSON.parse(await fs.promises.readFile(prefsPath(cfg), 'utf8'))
    return typeof doc === 'object' && doc !== null && !Array.isArray(doc)
      ? doc as Record<string, unknown>
      : {}
  } catch {
    return {} // missing or corrupt file → clean slate, never an error
  }
}

let writeSeq = 0

export async function writePrefs(doc: Record<string, unknown>, cfg: Config = CONFIG): Promise<void> {
  await fs.promises.mkdir(cfg.configDir, { recursive: true })
  // write-then-rename so a crash mid-write can't corrupt the stored prefs;
  // the tmp name is unique per write so overlapping PUTs can't swap bodies
  const tmp = path.join(cfg.configDir, `prefs.json.${process.pid}.${writeSeq++}.tmp`)
  await fs.promises.writeFile(tmp, JSON.stringify(doc, null, 2))
  await fs.promises.rename(tmp, prefsPath(cfg))
}

/** S-52: atomic write for OTHER files under configDir (theme files). Lives
 * here so this module stays the only disk writer; same write-then-rename
 * crash safety as prefs. relPath is joined under cfg.configDir. */
export async function writeConfigFile(relPath: string, content: string, cfg: Config = CONFIG): Promise<void> {
  const target = path.join(cfg.configDir, relPath)
  await fs.promises.mkdir(path.dirname(target), { recursive: true })
  const tmp = `${target}.${process.pid}.${writeSeq++}.tmp`
  await fs.promises.writeFile(tmp, content)
  await fs.promises.rename(tmp, target)
}

export function createPrefsRouter(cfg: Config = CONFIG): Router {
  const router = Router()
  router.get('/prefs', async (_req, res) => {
    res.json(await readPrefs(cfg))
  })
  router.put('/prefs', async (req, res) => {
    const doc: unknown = req.body
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
      res.status(400).json({ error: 'prefs must be a JSON object' })
      return
    }
    try {
      await writePrefs(doc as Record<string, unknown>, cfg)
      res.json({ ok: true })
    } catch (e) {
      res.status(500).json({ error: `prefs write failed: ${(e as Error).message}` })
    }
  })
  return router
}
