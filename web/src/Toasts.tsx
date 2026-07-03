/** S-83: the bottom-right toast stack. Renders the store; hover pins the
 * hovered toast's timer; the action button (Retry / View log) runs and
 * dismisses. */
import { useSyncExternalStore } from 'react'
import { Icon } from './icons.js'
import { dismissToast, listToasts, pinToast, subscribeToasts, unpinToast } from './toasts.js'

export default function Toasts() {
  const toasts = useSyncExternalStore(subscribeToasts, listToasts)
  if (toasts.length === 0) return null
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(t => (
        <div
          key={t.id}
          className={`toast ${t.tone}`}
          onMouseEnter={() => pinToast(t.id)}
          onMouseLeave={() => unpinToast(t.id)}
        >
          <span className="msg">{t.text}</span>
          {t.action && (
            <button className="btn act-btn" onClick={() => { dismissToast(t.id); t.action!.run() }}>
              {t.action.label}
            </button>
          )}
          <button className="x" aria-label="Dismiss notification" onClick={() => dismissToast(t.id)}>
            <Icon name="x" size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
