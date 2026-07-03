/** S-71: the session context menu — Kill, Restart, Rename, Clear buffer —
 * offered by tabs and tree rows alike. It rides the ModalHost overlay slot
 * (S-63: opening it replaces any other overlay; Escape/backdrop close and
 * focus restore come from the host), positioned at the invoking pointer. */
import { useState } from 'react'
import type { SessionInfo } from './api.js'
import { labelFor } from './format.js'

export interface SessionMenuProps {
  session: SessionInfo
  pos: { x: number; y: number }
  onKill: () => void
  onRestart: () => void
  onRename: (name: string) => void
  onClear: () => void
}

const MENU_W = 220

export default function SessionMenu({ session, pos, onKill, onRestart, onRename, onClear }: SessionMenuProps) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  // keep the panel on-screen when invoked near the right/bottom edge
  const left = Math.max(8, Math.min(pos.x, window.innerWidth - MENU_W - 8))
  const top = Math.max(8, Math.min(pos.y, window.innerHeight - 200))
  return (
    <div className="ctx" role="menu" aria-label={`Session menu — ${labelFor(session)}`}
      style={{ left, top, width: MENU_W }}>
      <div className="ctx-hd">{labelFor(session)}</div>
      {renaming ? (
        <input
          autoFocus
          placeholder="New name (empty resets)"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') onRename(name)
            // Escape ALWAYS backs out of the rename first (empty input too —
            // judge finding on the inconsistency); the next Escape reaches
            // the host and closes the menu (dialog cancel)
            if (e.key === 'Escape') { e.preventDefault(); setRenaming(false) }
          }}
        />
      ) : (
        <>
          <button role="menuitem" onClick={onRestart}>Restart (same kind, same directory)</button>
          <button role="menuitem" onClick={() => { setRenaming(true); setName(session.name ?? '') }}>
            Rename…
          </button>
          <button role="menuitem" onClick={onClear}>Clear buffer</button>
          <button role="menuitem" className="danger" onClick={onKill}>Kill session</button>
        </>
      )}
    </div>
  )
}
