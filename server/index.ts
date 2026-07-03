import express from 'express'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONFIG } from './config.js'
import { createPrefsRouter } from './prefs.js'
import { projectsRouter } from './projects.js'
import { attachPtyServer, sessionsRouter } from './sessions.js'
import { createTasksRouter } from './tasks.js'
import { createThemesRouter } from './themes.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function createServer(): http.Server {
  const app = express()
  app.use(express.json())
  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.use('/api', projectsRouter)
  app.use('/api', createPrefsRouter())
  app.use('/api', createTasksRouter())
  app.use('/api', createThemesRouter())
  app.use('/api', sessionsRouter)
  app.use(express.static(path.join(__dirname, '..', 'web', 'dist')))
  const server = http.createServer(app)
  attachPtyServer(server)
  return server
}

/** S-1: always binds 127.0.0.1 — non-loopback exposure is out of scope by decision. */
export function startServer(port: number = CONFIG.port): Promise<http.Server> {
  const server = createServer()
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().then(s => {
    const addr = s.address()
    const port = typeof addr === 'object' && addr ? addr.port : CONFIG.port
    console.log(`Home Base running at http://localhost:${port}`)
  }).catch(err => {
    console.error(`Home Base failed to start: ${err.message}`)
    process.exit(1)
  })
}
