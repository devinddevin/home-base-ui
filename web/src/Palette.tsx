import { useEffect, useMemo, useRef, useState } from 'react'
import type { PaletteAction } from './actions.js'
import { fuzzyScore } from './fuzzy.js'

interface Props {
  actions: PaletteAction[]
  onClose: () => void
}

const VISIBLE = 12

/** S-10: Ctrl+K palette — fuzzy filter, arrows to move, Enter to run,
 * Escape to close. Entirely keyboard-drivable; mouse is a convenience. */
export default function Palette({ actions, onClose }: Props) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => setSel(0), [q])

  const visible = useMemo(() => actions
    .map(a => ({ a, s: fuzzyScore(q, a.title) }))
    .filter(x => x.s !== null)
    .sort((x, y) => y.s! - x.s!) // stable: ties keep registry order
    .slice(0, VISIBLE)
    .map(x => x.a), [q, actions])

  const runAndClose = (a: PaletteAction | undefined) => {
    if (!a) return
    onClose()
    a.run()
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, visible.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); runAndClose(visible[sel]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  return (
    <div className="pal-overlay" onClick={onClose}>
      <div className="pal" onClick={e => e.stopPropagation()}>
        <input
          ref={inputRef} className="pal-input" placeholder="Type to jump or act…"
          value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey}
        />
        <div className="pal-list">
          {visible.map((a, i) => (
            <div
              key={a.id} className={`pal-item${i === sel ? ' on' : ''}`} data-action-id={a.id}
              onMouseEnter={() => setSel(i)} onClick={() => runAndClose(a)}
            >
              <span>{a.title}</span>
              {a.hint && <span className="hint">{a.hint}</span>}
            </div>
          ))}
          {visible.length === 0 && <div className="pal-item hint">no matches</div>}
        </div>
      </div>
    </div>
  )
}
