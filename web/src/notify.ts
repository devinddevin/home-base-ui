import type { SessionInfo, SessionStatus } from './api.js'
import { labelFor } from './format.js'

/** Injected browser surface — tests pass fakes; real bindings below. */
export interface NotifyDeps {
  permission: () => NotificationPermission
  requestPermission: () => Promise<NotificationPermission>
  /** S-76: `tag` dedupes (same tag replaces, so reloads can't stack copies);
   * `onClick` fires when the user activates the notification. */
  show: (title: string, body: string, tag: string, onClick?: () => void) => void
  setBadge: (count: number) => void
  clearBadge: () => void
  setTitle: (title: string) => void
  /** S-75: swap the favicon to its badged variant while sessions wait. */
  setFaviconBadge: (on: boolean) => void
}

/** S-8: sessions newly flipped to waiting fire a notification, and the badge
 * and tab title always carry the waiting count. S-23: denied permission means
 * no notification and no error; an undecided permission is asked exactly once
 * — never a re-prompt loop. S-75: document.title and the favicon carry the
 * waiting state. S-76: notifications are tagged per session, coalesce when
 * several wait at once, and clicking one focuses that session. */
const APP_NAME = 'Home Base'
export const COALESCED_TAG = 'needs-you'

export function createNotifier(deps: NotifyDeps, onFocusSession?: (id: string) => void) {
  let prev = new Map<string, SessionStatus>()
  let pendingAsk: Promise<NotificationPermission> | null = null
  let asked = false
  return {
    async onSessions(sessions: SessionInfo[]): Promise<void> {
      const waiting = sessions.filter(s => s.status === 'waiting')
      deps.setTitle(waiting.length > 0 ? `(${waiting.length} waiting) ${APP_NAME}` : APP_NAME)
      deps.setFaviconBadge(waiting.length > 0)
      if (waiting.length > 0) deps.setBadge(waiting.length)
      else deps.clearBadge()

      // A reload re-notifies sessions that are still waiting — deliberate:
      // they still need you, and the earlier notification may be long gone.
      // The per-session tag makes the re-fire replace, not duplicate (S-76).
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
      const still = newly.filter(s => prev.get(s.id) === 'waiting')
      if (still.length === 0) return
      const waitingNow = [...prev.values()].filter(st => st === 'waiting').length
      if (waitingNow > 1) {
        // S-76: several sessions wait — one coalesced notification (constant
        // tag: the next edge replaces it) that jumps to the freshest waiter
        const target = still[still.length - 1]!
        deps.show('Needs you', `${waitingNow} sessions are waiting for input`,
          COALESCED_TAG, () => onFocusSession?.(target.id))
      } else {
        const s = still[0]!
        deps.show('Needs you', `${labelFor(s)} is waiting for input`,
          `session:${s.id}`, () => onFocusSession?.(s.id))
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
  // S-75: the favicon badge — the base icon with a warning dot drawn on it,
  // rendered once and cached; missing pieces degrade to no-op (S-23).
  let originalHref: string | null = null
  let badgedHref: string | null = null
  const setFaviconBadge = (on: boolean) => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) return
    originalHref ??= link.href
    if (!on) {
      link.href = originalHref
      return
    }
    if (badgedHref) {
      link.href = badgedHref
      return
    }
    const img = new Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = c.height = 64
        const ctx = c.getContext('2d')
        if (!ctx) return
        ctx.drawImage(img, 0, 0, 64, 64)
        ctx.fillStyle = '#e2b03f' // warning dot — favicons can't read theme vars
        ctx.beginPath()
        ctx.arc(47, 17, 15, 0, Math.PI * 2)
        ctx.fill()
        badgedHref = c.toDataURL('image/png')
        link.href = badgedHref
      } catch { /* canvas blocked — title + badge still carry the state */ }
    }
    img.src = originalHref
  }
  return {
    permission: () => (hasNotification ? Notification.permission : 'denied'),
    requestPermission: () =>
      hasNotification ? Notification.requestPermission() : Promise.resolve('denied' as const),
    show: (title, body, tag, onClick) => {
      try {
        const n = new Notification(title, { body, tag })
        n.onclick = () => {
          window.focus()
          onClick?.()
          n.close()
        }
      } catch { /* S-23: never an error */ }
    },
    setBadge: n => { nav.setAppBadge?.(n).catch(() => {}) },
    clearBadge: () => { nav.clearAppBadge?.().catch(() => {}) },
    setTitle: t => { document.title = t },
    setFaviconBadge,
  }
}
