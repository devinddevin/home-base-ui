/** S-77: find-in-terminal — the bar itself. Pure UI: the owner wires
 * onQuery/onNav to the xterm search addon and gets Escape back as onClose
 * (it must refocus the terminal). */
import { useState } from 'react'
import { Icon } from './icons.js'

export interface SearchResults { index: number; count: number }

export default function TermSearch({ onQuery, onNav, onClose, results }: {
  onQuery: (q: string) => void
  onNav: (dir: 'next' | 'prev') => void
  onClose: () => void
  results: SearchResults | null
}) {
  const [q, setQ] = useState('')
  return (
    <div className="term-search" role="search" aria-label="Find in terminal">
      <input
        autoFocus
        placeholder="Find"
        value={q}
        onChange={e => { setQ(e.target.value); onQuery(e.target.value) }}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); onNav(e.shiftKey ? 'prev' : 'next') }
          if (e.key === 'Escape') { e.preventDefault(); onClose() }
        }}
      />
      <span className="cnt" aria-live="polite">
        {q.length === 0 ? '' : results && results.count > 0 ? `${results.index + 1}/${results.count}` : '0/0'}
      </span>
      <button aria-label="Previous match" onClick={() => onNav('prev')}><Icon name="chevron-up" size={12} /></button>
      <button aria-label="Next match" onClick={() => onNav('next')}><Icon name="chevron-down" size={12} /></button>
      <button aria-label="Close find" onClick={onClose}><Icon name="x" size={12} /></button>
    </div>
  )
}
