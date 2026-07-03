/** S-14/S-15: appearance panel — the three presets plus custom themes from
 * the old cockpit's config dir (served unchanged). Clicking a row applies
 * the theme instantly and persists the choice. */
import { useEffect, useState } from 'react'
import { getThemes, type Theme } from './api.js'
import { PRESETS, themeIdOf } from './theme.js'

export default function Appearance({ activeId, onPick, onClose }: {
  activeId: string
  onPick: (t: Theme, custom: boolean) => void
  onClose: () => void
}) {
  const [custom, setCustom] = useState<Theme[] | null>(null)
  useEffect(() => { getThemes().then(r => setCustom(r.custom)).catch(() => setCustom([])) }, [])

  // rows key/select by the namespaced id — a custom theme may share a
  // preset's display name (judge finding)
  const row = (t: Theme, isCustom: boolean) => {
    const id = themeIdOf(t, isCustom)
    return (
      <button key={id} className={`ap-row${id === activeId ? ' on' : ''}`} onClick={() => onPick(t, isCustom)}>
        <span className="sw">
          {[t.ui.bg0, t.ui.bg1, t.ui.accent, t.ui.success, t.ui.warning].map((c, i) => (
            <i key={i} style={{ background: c }} />
          ))}
        </span>
        <span className="nm">{t.name}</span>
        {isCustom && <span className="tag">custom</span>}
        {id === activeId && <span className="cur">✓</span>}
      </button>
    )
  }

  return (
    <div className="pal-overlay" onClick={onClose}>
      <div className="pal ap" onClick={e => e.stopPropagation()}>
        <div className="ap-h">Appearance</div>
        <div className="ap-list">
          {PRESETS.map(p => row(p, false))}
          {custom === null && <div className="ap-note">loading custom themes…</div>}
          {custom?.map(c => row(c, true))}
          {custom?.length === 0 && <div className="ap-note">no custom themes found</div>}
        </div>
      </div>
    </div>
  )
}
