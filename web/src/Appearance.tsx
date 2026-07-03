/** S-14/S-15: appearance panel — the three presets plus custom themes from
 * the old cockpit's config dir (served unchanged). Clicking a row applies
 * the theme instantly and persists the choice. The custom list is App state
 * (one list drives this panel AND the palette actions); opening the panel
 * refreshes it so theme files added after boot appear everywhere. */
import { useEffect } from 'react'
import { getThemes, type Theme } from './api.js'
import { Icon } from './icons.js'
import { PRESETS, themeIdOf } from './theme.js'
import { Chip } from './ui.js'

export default function Appearance({ custom, onThemes, activeId, onPick, copyOnSelect, onCopyOnSelect }: {
  custom: Theme[]
  onThemes: (list: Theme[]) => void
  activeId: string
  onPick: (t: Theme, id: string) => void
  /** S-78: terminal copy-on-select — persisted with the other appearance prefs. */
  copyOnSelect: boolean
  onCopyOnSelect: (on: boolean) => void
}) {
  useEffect(() => { getThemes().then(r => onThemes(r.custom)).catch(() => {}) }, [])

  // rows key/select by the namespaced id — a custom theme may share a
  // preset's display name (judge finding)
  const row = (t: Theme, isCustom: boolean) => {
    const id = themeIdOf(t, isCustom)
    return (
      <button key={id} className={`ap-row${id === activeId ? ' on' : ''}`} onClick={() => onPick(t, id)}>
        <span className="sw">
          {[t.ui.bg0, t.ui.bg1, t.ui.accent, t.ui.success, t.ui.warning].map((c, i) => (
            <i key={i} style={{ background: c }} />
          ))}
        </span>
        <span className="nm">{t.name}</span>
        {isCustom && <Chip tone="accent" className="tag">custom</Chip>}
        {id === activeId && <span className="cur"><Icon name="check" size={12} label="active theme" /></span>}
      </button>
    )
  }

  // Escape/backdrop close and focus restore belong to the ModalHost this
  // panel renders inside (T-16, S-63/S-64) — no overlay chrome here.
  return (
    <div className="pal ap">
      <div className="ap-h">Appearance</div>
      <div className="ap-list">
        {PRESETS.map(p => row(p, false))}
        {custom.map(c => row(c, true))}
        {custom.length === 0 && <div className="ap-note">no custom themes found</div>}
      </div>
      {/* S-78: terminal behavior that belongs with appearance prefs */}
      <label className="ap-toggle">
        <input
          type="checkbox"
          checked={copyOnSelect}
          onChange={e => onCopyOnSelect(e.target.checked)}
        />
        Copy terminal selection to clipboard automatically
      </label>
    </div>
  )
}
