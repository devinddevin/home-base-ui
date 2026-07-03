import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { currentTheme, onThemeChange, xtermTheme } from './theme.js'

const BACKOFF_START_MS = 500
const BACKOFF_MAX_MS = 8000
const WRITE_CHUNK = 64 * 1024

export default function TerminalView({ sessionId, active }: { sessionId: string; active: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [detached, setDetached] = useState(false)

  useEffect(() => {
    const host = hostRef.current!
    // S-14: xterm can't read CSS vars — it takes concrete colors from the
    // active theme and re-themes live on change.
    const term = new Terminal({
      scrollback: 5000,
      fontFamily: currentTheme().ui.fontMono,
      fontSize: 14,
      theme: xtermTheme(currentTheme()),
    })
    const offTheme = onThemeChange(t => {
      term.options.theme = xtermTheme(t)
      term.options.fontFamily = t.ui.fontMono
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    fit.fit()

    // S-6/S-22 client half: track how many pty bytes we've processed, and on
    // every (re)connect ask the server to replay from exactly there.
    let offset = 0
    let ws: WebSocket | null = null
    let backoff = BACKOFF_START_MS
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let done = false // unmounted, session exited, or server says unknown

    const connect = () => {
      if (done) return
      const since = offset
      ws = new WebSocket(`ws://${location.host}/pty?id=${sessionId}&since=${since}`)
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => {
        setDetached(false)
        backoff = BACKOFF_START_MS
        ws!.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
      }
      ws.onmessage = ev => {
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data)
            if (msg.type === 'attached') {
              // The server replays from `from`, not necessarily our `since`:
              // resume byte accounting there, and say so if output was evicted.
              offset = msg.from
              if (msg.from > since)
                term.write(`\r\n\x1b[2m[${msg.from - since} bytes of output scrolled out of the server buffer]\x1b[0m\r\n`)
            }
            if (msg.type === 'exit') {
              done = true
              term.write(`\r\n\x1b[2m[exited: ${msg.code}]\x1b[0m\r\n`)
            }
            if (msg.type === 'cleared') {
              // S-71: the server dropped its buffer — mirror it and resume
              // offset accounting at the new stream start
              offset = typeof msg.total === 'number' ? msg.total : offset
              term.reset()
            }
            if (msg.type === 'error') {
              done = true
              term.write(`\r\n\x1b[31m[${msg.message}]\x1b[0m\r\n`)
            }
          } catch { /* not a control frame */ }
          return
        }
        const bytes = new Uint8Array(ev.data)
        offset += bytes.byteLength
        // Chunked writes keep xterm responsive on multi-MB replays.
        for (let i = 0; i < bytes.byteLength; i += WRITE_CHUNK) term.write(bytes.subarray(i, i + WRITE_CHUNK))
      }
      ws.onclose = () => {
        if (done) return
        setDetached(true)
        retryTimer = setTimeout(connect, backoff)
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
      }
    }
    connect()

    const onData = term.onData(d => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'input', data: d }))
    })
    const ro = new ResizeObserver(() => {
      fit.fit()
      if (ws?.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
    })
    ro.observe(host)

    return () => {
      done = true
      if (retryTimer) clearTimeout(retryTimer)
      ro.disconnect()
      offTheme()
      onData.dispose()
      ws?.close()
      term.dispose()
    }
  }, [sessionId])

  useEffect(() => { if (active) hostRef.current?.querySelector('textarea')?.focus() }, [active])

  // T-17 chrome polish: breathing room around the grid (the xterm viewport
  // supplies its own right-side scrollbar gutter, hence the slim 4px);
  // background stays --term-bg so the padding paints exactly what xterm
  // paints (S-14 — no off-shade ring). Wrapper padding and host inset must
  // agree, hence the one constant.
  const TERM_INSET = '12px 4px 12px 16px'
  return (
    <div style={{
      position: 'absolute', inset: 0, padding: TERM_INSET, background: 'var(--term-bg)',
      display: active ? 'block' : 'none',
    }}>
      {detached && (
        <div style={{
          position: 'absolute', top: 12, right: 16, zIndex: 1, padding: '3px 10px',
          borderRadius: 7, fontSize: 11, background: 'var(--warn-tint-bg)', color: 'var(--warn)',
          border: '1px solid var(--warn-tint-border)',
        }}>
          reconnecting…
        </div>
      )}
      <div ref={hostRef} style={{ position: 'absolute', inset: TERM_INSET }} />
    </div>
  )
}
