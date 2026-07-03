// S-84: the exited-session footer's key policy — Enter closes, R reruns.
// Focus gating is structural: the caller feeds keys from its own xterm
// instance, which only receives them while that pane holds focus. Modifier
// chords must NOT trigger — Ctrl+R is reload muscle-memory, not a rerun.
export type FooterAction = 'close' | 'rerun' | null

export const footerAction = (
  e: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean },
): FooterAction => {
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  if (e.key === 'Enter') return 'close'
  if (e.key.toLowerCase() === 'r') return 'rerun'
  return null
}
