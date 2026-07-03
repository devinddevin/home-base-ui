import type { SessionInfo, SessionStatus } from './api.js'
import { titleFor } from './format.js'

/** Injected browser surface — tests pass fakes; real bindings below. */
export interface NotifyDeps {
  permission: () => NotificationPermission
  requestPermission: () => Promise<NotificationPermission>
  show: (title: string, body: string) => void
  setBadge: (count: number) => void
  clearBadge: () => void
  setTitle: (title: string) => void
}

/** S-8: sessions newly flipped to waiting fire a notification, and the badge
 * and tab title always carry the waiting count. S-23: denied permission means
 * no notification and no error; an undecided permission is asked exactly once
 * — never a re-prompt loop. */
const APP_NAME = 'Home Base'

export function createNotifier(deps: NotifyDeps) {
  let prev = new Map<string, SessionStatus>()
  let pendingAsk: Promise<NotificationPermission> | null = null
  let asked = false
  return {
    async onSessions(sessions: SessionInfo[]): Promise<void> {
      const waiting = sessions.filter(s => s.status === 'waiting')
      deps.setTitle(waiting.length > 0 ? `(${waiting.length} waiting) ${APP_NAME}` : APP_NAME)
      if (waiting.length > 0) deps.setBadge(waiting.length)
      else deps.clearBadge()

      // A reload re-notifies sessions that are still waiting — deliberate:
      // they still need you, and the earlier notification may be long gone.
      const newly = waiting.filter(s => prev.get(s.id) !== 'waiting')
      prev = new Map(sessions.map(s => [s.id, s.status]))
      if (newly.length === 0) return

      let perm = deps.permission()
      if (perm === 'default') {
        // one ask ever (S-23) — but every caller awaits it, so edges that
        // land while the prompt is open still notify once granted
        if (!asked) {
          asked = true
          pendingAsk = deps.requestPermission()
        }
        perm = pendingAsk ? await pendingAsk : perm
      }
      if (perm !== 'granted') return
      // the prompt may have stayed open a while — only notify sessions that
      // still need you per the latest snapshot (prev tracks it across calls)
      for (const s of newly) {
        if (prev.get(s.id) !== 'waiting') continue
        deps.show('Needs you', `${titleFor(s.kind, s.cwd)} is waiting for input`)
      }
    },
  }
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (n: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

/** Real bindings. Every API is optional-guarded: a browser without
 * Notification or the Badging API degrades to title-only (S-23). */
export function browserNotifyDeps(): NotifyDeps {
  const hasNotification = typeof Notification !== 'undefined'
  const nav = navigator as BadgeNavigator
  return {
    permission: () => (hasNotification ? Notification.permission : 'denied'),
    requestPermission: () =>
      hasNotification ? Notification.requestPermission() : Promise.resolve('denied' as const),
    show: (title, body) => {
      try { new Notification(title, { body }) } catch { /* S-23: never an error */ }
    },
    setBadge: n => { nav.setAppBadge?.(n).catch(() => {}) },
    clearBadge: () => { nav.clearAppBadge?.().catch(() => {}) },
    setTitle: t => { document.title = t },
  }
}
