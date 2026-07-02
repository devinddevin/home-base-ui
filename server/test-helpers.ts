import type http from 'node:http'
import { AddressInfo } from 'node:net'
import { loadConfig } from './config.js'
import { startServer } from './index.js'

export const cfg = loadConfig({})

export interface TestServer {
  server: http.Server
  base: string
  wsBase: string
}

/** Boot the real server on an ephemeral port. Callers own server.close(). */
export async function bootServer(): Promise<TestServer> {
  const server = await startServer(0)
  const { port } = server.address() as AddressInfo
  return { server, base: `http://127.0.0.1:${port}`, wsBase: `ws://127.0.0.1:${port}` }
}

export async function spawnBash(base: string, cwd: string = cfg.home): Promise<string> {
  const res = await fetch(`${base}/api/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'bash', cwd }),
  })
  return (await res.json()).id
}
