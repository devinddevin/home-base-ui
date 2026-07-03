// S-81: the Alt keyboard model — pure key → stage-intent resolution, so the
// bindings are testable apart from the window listener that dispatches them.
// `order` is the strip order including Overview at index 0.

export type AltIntent =
  | { type: 'focus'; id: string }
  | { type: 'close'; id: string }
  | null

type KeyLike = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'key'>

/** The neighbor in strip order, wrapping at both ends. */
export const cycleTab = (order: string[], current: string, dir: 1 | -1): string => {
  if (order.length === 0) return current
  const at = Math.max(0, order.indexOf(current))
  return order[(at + dir + order.length) % order.length]!
}

export function altIntent(e: KeyLike, order: string[], current: string): AltIntent {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null
  const k = e.key.toLowerCase()
  if (k === '0') return { type: 'focus', id: order[0]! } // Overview
  if (/^[1-9]$/.test(k)) {
    const id = order[Number(k)] // order[0] is Overview; Alt+1 = first tab
    return id ? { type: 'focus', id } : null
  }
  if (k === 'arrowleft') return { type: 'focus', id: cycleTab(order, current, -1) }
  if (k === 'arrowright') return { type: 'focus', id: cycleTab(order, current, 1) }
  if (k === 'w') return current === order[0] ? null : { type: 'close', id: current }
  return null
}
