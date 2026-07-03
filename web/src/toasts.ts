// S-83: the toast store — spawn/respawn/scaffold/task-run failures surface
// here (the tree's error slot keeps only scan errors). Pure module: the
// Toasts component subscribes; timers live here so auto-dismiss works even
// if nothing is mounted yet. Hover pinning = pause()/resume() per toast.
export interface Toast {
  id: number
  text: string
  tone: 'error' | 'ok'
  /** Retry (S-83) / View log (S-86) — label + callback; dismisses on use. */
  action?: { label: string; run: () => void }
}

const AUTO_DISMISS_MS = 6000

let seq = 0
let toasts: Toast[] = []
const timers = new Map<number, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()

const notify = () => { for (const fn of listeners) fn() }

const arm = (id: number) => {
  timers.set(id, setTimeout(() => dismissToast(id), AUTO_DISMISS_MS))
}

export function pushToast(text: string, opts: { tone?: Toast['tone']; action?: Toast['action'] } = {}): number {
  const t: Toast = { id: ++seq, text, tone: opts.tone ?? 'error', action: opts.action }
  toasts = [...toasts, t]
  arm(t.id)
  notify()
  return t.id
}

export function dismissToast(id: number): void {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
  if (!toasts.some(t => t.id === id)) return
  toasts = toasts.filter(t => t.id !== id)
  notify()
}

/** Hover pins the toast (S-83): the timer stops until the pointer leaves. */
export function pinToast(id: number): void {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
}

export function unpinToast(id: number): void {
  if (toasts.some(t => t.id === id) && !timers.has(id)) arm(id)
}

export const listToasts = (): Toast[] => toasts

export function subscribeToasts(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Test seam — drop everything, cancel timers. */
export function clearAllToasts(): void {
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  toasts = []
  notify()
}
