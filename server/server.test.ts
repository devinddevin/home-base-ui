import { describe, expect, it } from 'vitest'
import type http from 'node:http'
import { AddressInfo } from 'node:net'
import { loadConfig } from './config.js'
import { startServer } from './index.js'

/** Start on an ephemeral port; returns base URL + server for teardown. */
async function listen(): Promise<{ base: string; server: http.Server }> {
  const server = await startServer(0)
  const { port } = server.address() as AddressInfo
  return { base: `http://127.0.0.1:${port}`, server }
}

describe('S-1: server binds loopback only, default port 4321', () => {
  it('S-1: default port is 4321 when no env override is set', () => {
    expect(loadConfig({}).port).toBe(4321)
  })

  it('S-1: COCKPIT_PORT env overrides the port', () => {
    expect(loadConfig({ COCKPIT_PORT: '5321' }).port).toBe(5321)
  })

  it('S-1: startServer rejects cleanly when the port is already in use', async () => {
    const { server } = await listen()
    const { port } = server.address() as AddressInfo
    try {
      // Must reject via the startServer promise — not crash the process with an
      // unhandled 'error' event (the ws server re-emits http server errors).
      await expect(startServer(port)).rejects.toThrow(/EADDRINUSE/)
    } finally {
      server.close()
    }
  })

  it('S-1: started server is bound to 127.0.0.1, never a non-loopback interface', async () => {
    const { base, server } = await listen()
    try {
      expect((server.address() as AddressInfo).address).toBe('127.0.0.1')
      const res = await fetch(`${base}/api/health`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
    } finally {
      server.close()
    }
  })
})
