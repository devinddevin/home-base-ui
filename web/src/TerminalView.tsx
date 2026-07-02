import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

export default function TerminalView({ sessionId, active }: { sessionId: string; active: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current!
    const term = new Terminal({
      scrollback: 5000,
      fontFamily: "'Cascadia Code', ui-monospace, monospace",
      fontSize: 14,
      theme: { background: '#12151c' },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    fit.fit()

    const ws = new WebSocket(`ws://${location.host}/pty?id=${sessionId}`)
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
    ws.onmessage = ev => {
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data)
          if (msg.type === 'exit') term.write(`\r\n\x1b[2m[exited: ${msg.code}]\x1b[0m\r\n`)
          if (msg.type === 'error') term.write(`\r\n\x1b[31m[${msg.message}]\x1b[0m\r\n`)
        } catch { /* not a control frame */ }
        return
      }
      term.write(new Uint8Array(ev.data))
    }
    const onData = term.onData(d => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'input', data: d }))
    })
    const ro = new ResizeObserver(() => {
      fit.fit()
      if (ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
    })
    ro.observe(host)

    return () => { ro.disconnect(); onData.dispose(); ws.close(); term.dispose() }
  }, [sessionId])

  useEffect(() => { if (active) hostRef.current?.querySelector('textarea')?.focus() }, [active])

  return (
    <div ref={hostRef} style={{
      position: 'absolute', inset: 0, padding: 8, background: '#12151c',
      display: active ? 'block' : 'none',
    }} />
  )
}
