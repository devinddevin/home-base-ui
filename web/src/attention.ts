// S-74/S-75: pure attention logic — the App wires it to state and DOM.
import type { SessionInfo } from './api.js'

/** S-74: a non-visible session with output newer than its last viewing shows
 * the activity indicator; visible or exited sessions never do. */
export const hasActivity = (
  s: Pick<SessionInfo, 'status' | 'lastOutputAt'>,
  seenAt: number | undefined,
  visible: boolean,
): boolean =>
  !visible && s.status !== 'exited' && (s.lastOutputAt ?? 0) > (seenAt ?? 0)

/** S-75: the waiting-session cycle — from the current tab, the next waiting
 * session in list order (wrapping); null when nothing waits. */
export const nextWaiting = (sessions: SessionInfo[], currentId: string | null): SessionInfo | null => {
  const waiting = sessions.filter(s => s.status === 'waiting')
  if (waiting.length === 0) return null
  const at = waiting.findIndex(s => s.id === currentId)
  return waiting[(at + 1) % waiting.length]!
}
