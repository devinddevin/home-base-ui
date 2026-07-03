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
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => setSelected(0), [query])

  const visible = useMemo(() => actions
    .map(a => ({ action: a, score: fuzzyScore(query, a.title) }))
    .filter(x => x.score !== null)
    .sort((x, y) => y.score! - x.score!) // stable: ties keep registry order
    .slice(0, VISIBLE)
    .map(x => x.action), [query, actions])

  // clamp at read time — the reset effect lands a render after the list shrinks
  const selIdx = Math.min(selected, Math.max(0, visible.length - 1))

  const runAndClose = (a: PaletteAction | undefined) => {
    if (!a) return
    onClose()
    a.run()
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(Math.min(selIdx + 1, visible.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(Math.max(selIdx - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); runAndClose(visible[selIdx]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  return (
    <div className="pal-overlay" onClick={onClose}>
      <div className="pal" onClick={e => e.stopPropagation()}>
        <input
          ref={inputRef} className="pal-input" placeholder="Type to jump or act…"
          value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKey}
        />
        <div className="pal-list">
          {visible.map((a, i) => (
            <div
              key={a.id} className={`pal-item${i === selIdx ? ' on' : ''}`}
              onMouseEnter={() => setSelected(i)} onClick={() => runAndClose(a)}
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
