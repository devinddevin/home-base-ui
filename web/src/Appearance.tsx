/** S-14/S-15: appearance panel — the three presets plus custom themes from
 * the old cockpit's config dir (served unchanged). Clicking a row applies
 * the theme instantly and persists the choice. */
import { useEffect, useState } from 'react'
import { getThemes, type Theme } from './api.js'
import { PRESETS } from './theme.js'

export default function Appearance({ activeName, onPick, onClose }: {
  activeName: string
  onPick: (t: Theme) => void
  onClose: () => void
}) {
  const [custom, setCustom] = useState<Theme[] | null>(null)
  useEffect(() => { getThemes().then(r => setCustom(r.custom)).catch(() => setCustom([])) }, [])

  const row = (t: Theme, tag?: string) => (
    <button key={t.name} className={`ap-row${t.name === activeName ? ' on' : ''}`} onClick={() => onPick(t)}>
      <span className="sw">
        {[t.ui.bg0, t.ui.bg1, t.ui.accent, t.ui.success, t.ui.warning].map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </span>
      <span className="nm">{t.name}</span>
      {tag && <span className="tag">{tag}</span>}
      {t.name === activeName && <span className="cur">✓</span>}
    </button>
  )

  return (
    <div className="pal-overlay" onClick={onClose}>
      <div className="pal ap" onClick={e => e.stopPropagation()}>
        <div className="ap-h">Appearance</div>
        <div className="ap-list">
          {PRESETS.map(p => row(p))}
          {custom === null && <div className="ap-note">loading custom themes…</div>}
          {custom?.map(c => row(c, 'custom'))}
          {custom?.length === 0 && (
            <div className="ap-note">no custom themes in ~/.config/home-base/cockpit/themes</div>
          )}
        </div>
      </div>
    </div>
  )
}
