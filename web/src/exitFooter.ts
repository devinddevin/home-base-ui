// S-84: the exited-session footer's key policy — Enter closes, R reruns,
// and ONLY while that pane holds focus (the caller feeds keys from its own
// xterm instance, which is focus-scoped by construction; `focused` guards
// the window-level fallback path).
export type FooterAction = 'close' | 'rerun' | null

export const footerAction = (key: string, focused: boolean): FooterAction => {
  if (!focused) return null
  if (key === 'Enter') return 'close'
  if (key.toLowerCase() === 'r') return 'rerun'
  return null
}
