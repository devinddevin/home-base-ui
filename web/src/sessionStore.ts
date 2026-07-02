// Live mirror of the server's session list (S-5): one SSE subscription to
// /api/sessions/events, no polling. Uses fetch streaming rather than
// EventSource so the identical code path runs in the browser and in vitest.
import type { SessionInfo } from './api.js'

export interface SessionStore {
  sessions(): SessionInfo[]
  subscribe(fn: () => void): () => void
  dispose(): void
}

const RETRY_START_MS = 500
const RETRY_MAX_MS = 8000

/** Parse SSE frames out of a text stream, invoking onFrame(event, data). */
function feedFrames(buf: string, onFrame: (event: string, data: string) => void): string {
  for (;;) {
    const cut = buf.indexOf('\n\n')
    if (cut === -1) return buf
    const frame = buf.slice(0, cut)
    buf = buf.slice(cut + 2)
    let event = 'message'
    const data: string[] = []
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trim())
    }
    if (data.length > 0) onFrame(event, data.join('\n'))
  }
}

export function createSessionStore(base = ''): SessionStore {
  const byId = new Map<string, SessionInfo>()
  const listeners = new Set<() => void>()
  let disposed = false
  let retryMs = RETRY_START_MS
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let abort: AbortController | undefined

  const notify = () => { for (const fn of listeners) fn() }

  const onFrame = (event: string, data: string) => {
    if (event === 'snapshot') {
      byId.clear()
      for (const s of JSON.parse(data) as SessionInfo[]) byId.set(s.id, s)
    } else if (event === 'removed') {
      byId.delete((JSON.parse(data) as { id: string }).id)
    } else {
      const s = JSON.parse(data) as SessionInfo
      byId.set(s.id, s)
    }
    notify()
  }

  const connect = async () => {
    abort = new AbortController()
    try {
      const res = await fetch(`${base}/api/sessions/events`, { signal: abort.signal })
      if (!res.ok || !res.body) throw new Error(`events: ${res.status}`)
      retryMs = RETRY_START_MS
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf = feedFrames(buf + decoder.decode(value, { stream: true }), onFrame)
      }
    } catch { /* fall through to retry */ }
    if (disposed) return
    retryTimer = setTimeout(connect, retryMs)
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS)
  }
  void connect()

  return {
    sessions: () => [...byId.values()],
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    dispose() {
      disposed = true
      clearTimeout(retryTimer)
      abort?.abort()
      listeners.clear()
    },
  }
}
