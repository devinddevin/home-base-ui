import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { footerAction } from './exitFooter.js'
import { Icon } from './icons.js'
import TermSearch, { type SearchResults } from './TermSearch.js'
import { openLinkIfModified } from './linkOpener.js'
import { newLinesBelow } from './termScroll.js'
import { shouldSyncResize } from './termFit.js'
import { currentTheme, onThemeChange, xtermTheme } from './theme.js'

const BACKOFF_START_MS = 500
const BACKOFF_MAX_MS = 8000
const WRITE_CHUNK = 64 * 1024

interface Props {
  sessionId: string
  active: boolean
  /** S-78: persisted Appearance toggle — selection lands on the clipboard. */
  copyOnSelect: boolean
  /** S-84: the exit footer's Enter-to-close / R-to-rerun land here. */
  onCloseTab: () => void
  onRerun: () => void
}

export default function TerminalView({ sessionId, active, copyOnSelect, onCloseTab, onRerun }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [detached, setDetached] = useState(false)
  // S-84: exited → footer with the code; keys handled by THIS pane's xterm
  const [exited, setExited] = useState<{ code: number | null } | null>(null)
  const exitedRef = useRef(false)
  const onCloseTabRef = useRef(onCloseTab)
  onCloseTabRef.current = onCloseTab
  const onRerunRef = useRef(onRerun)
  onRerunRef.current = onRerun
  // S-77 find bar; S-79 jump pill
  const [searchOpen, setSearchOpen] = useState(false)
  const [results, setResults] = useState<SearchResults | null>(null)
  const [pill, setPill] = useState(0)
  const termRef = useRef<Terminal | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  // `active`/`copyOnSelect` change without tearing the terminal down — the
  // long-lived effect below reads them through refs
  const activeRef = useRef(active)
  activeRef.current = active
  const copyRef = useRef(copyOnSelect)
  copyRef.current = copyOnSelect
  const searchOpenRef = useRef(false)
  // S-82: the main effect installs the real refit; [active] calls it on show
  const refitRef = useRef<() => void>(() => {})

  useEffect(() => {
    const host = hostRef.current!
    // S-14: xterm can't read CSS vars — it takes concrete colors from the
    // active theme and re-themes live on change.
    const term = new Terminal({
      scrollback: 5000,
      fontFamily: currentTheme().ui.fontMono,
      fontSize: 14,
      theme: xtermTheme(currentTheme()),
      // S-78 note rides here too: WCAG floor for themes with dim ANSI colors
      minimumContrastRatio: 4.5,
      // S-77: the search addon's result decorations live behind this flag —
      // without it findNext throws and the find bar reads 0/0 (e2e finding)
      allowProposedApi: true,
    })
    termRef.current = term
    const offTheme = onThemeChange(t => {
      term.options.theme = xtermTheme(t)
      term.options.fontFamily = t.ui.fontMono
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    // S-77: find-in-terminal
    const search = new SearchAddon()
    term.loadAddon(search)
    searchRef.current = search
    const offResults = search.onDidChangeResults(r =>
      setResults(r ? { index: r.resultIndex, count: r.resultCount } : null))
    // S-78: URLs activate on Ctrl+click only — a plain click is a selection
    term.loadAddon(new WebLinksAddon((e, uri) => openLinkIfModified(e, uri)))
    term.open(host)
    // WebGL renderer with graceful fallback: context loss (GPU reset, tab
    // backgrounding) disposes the addon and xterm falls back to canvas/DOM
    let webgl: WebglAddon | null = null
    try {
      webgl = new WebglAddon()
      webgl.onContextLoss(() => { webgl?.dispose(); webgl = null })
      term.loadAddon(webgl)
    } catch { webgl = null /* no WebGL here — the default renderer carries on */ }
    if (activeRef.current) fit.fit() // S-82: never measure a hidden pane

    // S-78: Ctrl+Shift+C/V clipboard, S-77: Ctrl+Shift+F opens find — these
    // must win over the shell, so they're claimed at the xterm key hook.
    // S-84: after exit, the same hook serves the footer (per-pane by
    // construction — only the focused terminal's xterm sees keys).
    term.attachCustomKeyEventHandler(e => {
      if (e.type !== 'keydown') return true
      // Ctrl+Shift chords come first so they keep working after exit —
      // searching or copying a dead session's scrollback is exactly the
      // post-mortem case (spec-review finding)
      if (e.ctrlKey && e.shiftKey) {
        if (e.code === 'KeyF') {
          setSearchOpen(true)
          searchOpenRef.current = true
          return false
        }
        if (e.code === 'KeyC') {
          const sel = term.getSelection()
          if (sel) void navigator.clipboard?.writeText(sel).catch(() => {})
          return false
        }
        if (e.code === 'KeyV') {
          void navigator.clipboard?.readText()
            .then(t => { if (t) term.paste(t) })
            .catch(() => { /* permission denied — the shell shortcut still works */ })
          return false
        }
        return true
      }
      if (exitedRef.current) {
        const act = footerAction(e)
        if (act === 'close') { onCloseTabRef.current(); return false }
        if (act === 'rerun') { onRerunRef.current(); return false }
      }
      return true
    })
    // S-78: copy-on-select (the ref tracks the persisted toggle live) —
    // debounced: a drag fires selection changes continuously, and one write
    // when the selection settles beats clipboard thrash (judge finding)
    let copyTimer: ReturnType<typeof setTimeout> | undefined
    const onSelect = term.onSelectionChange(() => {
      if (!copyRef.current) return
      clearTimeout(copyTimer)
      copyTimer = setTimeout(() => {
        if (term.hasSelection())
          void navigator.clipboard?.writeText(term.getSelection()).catch(() => {})
      }, 150)
    })

    // S-79: count lines that arrive while scrolled up; the anchor re-pins to
    // the scrollback base whenever the viewport touches bottom. Coalesced to
    // one state write per frame — onWriteParsed fires per chunk and a fast
    // build would otherwise re-render per write (review finding).
    let anchorBaseY = 0
    let pillRaf = 0
    const updatePill = () => {
      if (pillRaf) return
      pillRaf = requestAnimationFrame(() => {
        pillRaf = 0
        const b = term.buffer.active
        const atBottom = b.viewportY >= b.baseY
        if (atBottom) anchorBaseY = b.baseY
        setPill(newLinesBelow(atBottom, b.baseY, anchorBaseY))
      })
    }
    const onScroll = term.onScroll(updatePill)
    const onParsed = term.onWriteParsed(updatePill)

    // S-6/S-22 client half: track how many pty bytes we've processed, and on
    // every (re)connect ask the server to replay from exactly there.
    let offset = 0
    let ws: WebSocket | null = null
    let backoff = BACKOFF_START_MS
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let done = false // unmounted, session exited, or server says unknown

    const syncSize = () => {
      // S-82: a hidden pane never sends a resize to its pty
      if (!shouldSyncResize(activeRef.current, term.cols, term.rows)) return
      if (ws?.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
    }

    const connect = () => {
      if (done) return
      const since = offset
      ws = new WebSocket(`ws://${location.host}/pty?id=${sessionId}&since=${since}`)
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => {
        setDetached(false)
        backoff = BACKOFF_START_MS
        syncSize()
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
              exitedRef.current = true
              setExited({ code: (msg.code ?? null) as number | null })
            }
            if (msg.type === 'cleared') {
              // S-71: the server dropped its buffer — mirror it and resume
              // offset accounting at the new stream start; the pill anchor
              // re-pins with the reset scrollback (review finding)
              offset = typeof msg.total === 'number' ? msg.total : offset
              term.reset()
              anchorBaseY = 0
              setPill(0)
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
      if (!activeRef.current) return // S-82: don't fit what isn't laid out
      fit.fit()
      syncSize()
    })
    ro.observe(host)
    // the [active] effect below re-fits through this ref so the long-lived
    // effect doesn't need `active` in its deps
    refitRef.current = () => {
      fit.fit()
      syncSize()
    }

    return () => {
      done = true
      if (pillRaf) cancelAnimationFrame(pillRaf)
      clearTimeout(copyTimer)
      if (retryTimer) clearTimeout(retryTimer)
      ro.disconnect()
      refitRef.current = () => {}
      offTheme()
      offResults.dispose()
      onSelect.dispose()
      onScroll.dispose()
      onParsed.dispose()
      onData.dispose()
      ws?.close()
      // React detaches the DOM BEFORE passive-effect cleanup runs, and the
      // WebGL addon's teardown throws against a detached canvas — which
      // would crash the whole unmounting tree (split reparents a terminal
      // and hit exactly this; e2e finding). Dispose it defensively first;
      // anything else that throws in teardown is a real bug — surface it.
      try { webgl?.dispose(); webgl = null } catch { webgl = null }
      try { term.dispose() } catch (e) { console.warn('terminal teardown:', e) }
      termRef.current = null
      searchRef.current = null
    }
  }, [sessionId])

  // S-82: on re-show, refit to the pane's real dimensions (and take focus)
  useEffect(() => {
    if (!active) return
    refitRef.current()
    if (!searchOpenRef.current) hostRef.current?.querySelector('textarea')?.focus()
  }, [active])

  // S-77 wiring: the bar drives the search addon; decorations give the
  // result counts and Escape hands focus back to the terminal. Colors MUST
  // be hex — the addon's parser rejects rgba() strings (it threw inside the
  // query handler and wedged the whole app; e2e finding), so alpha rides in
  // as an 8-digit-hex suffix on the theme's 6-digit accent.
  const searchDecorations = () => {
    const accent = currentTheme().ui.accent
    return {
      matchOverviewRuler: `${accent}99`,
      activeMatchColorOverviewRuler: accent,
      matchBackground: `${accent}40`,
      activeMatchBackground: `${accent}80`,
    }
  }
  // an addon exception must never escape into React and wedge the shell —
  // a failed search just reads 0/0
  const lastQuery = useRef('')
  const runQuery = (q: string) => {
    lastQuery.current = q
    try {
      if (q.length === 0) {
        searchRef.current?.clearDecorations()
        setResults(null)
        return
      }
      searchRef.current?.findNext(q, { incremental: true, decorations: searchDecorations() })
    } catch { setResults(null) }
  }
  const runNav = (dir: 'next' | 'prev') => {
    const q = lastQuery.current
    if (!q) return
    try {
      if (dir === 'next') searchRef.current?.findNext(q, { decorations: searchDecorations() })
      else searchRef.current?.findPrevious(q, { decorations: searchDecorations() })
    } catch { setResults(null) }
  }
  const closeSearch = () => {
    setSearchOpen(false)
    searchOpenRef.current = false
    setResults(null)
    searchRef.current?.clearDecorations()
    hostRef.current?.querySelector('textarea')?.focus() // S-77: refocus
  }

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
      {/* S-84: honest copy — input goes nowhere until the socket is back */}
      {detached && !exited && <div className="term-badge">reconnecting — keystrokes paused</div>}
      {exited && (
        <div className="term-footer">
          exited{exited.code === null ? ' (killed)' : ` ${exited.code}`}
          {' · '}<kbd className="bind">Enter</kbd> closes
          {' · '}<kbd className="bind">R</kbd> reruns
        </div>
      )}
      {searchOpen && (
        <TermSearch onQuery={runQuery} onNav={runNav} onClose={closeSearch} results={results} />
      )}
      {pill > 0 && (
        // S-79: click snaps to the bottom (typing does too — xterm's
        // scrollOnUserInput default)
        <button className="term-pill" onClick={() => { termRef.current?.scrollToBottom(); termRef.current?.focus() }}>
          <Icon name="arrow-down" size={12} /> {pill} new line{pill === 1 ? '' : 's'}
        </button>
      )}
      <div ref={hostRef} style={{ position: 'absolute', inset: TERM_INSET }} />
    </div>
  )
}
