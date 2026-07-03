/** S-89: loading regions show geometry-matched skeletons — but only after a
 * grace window, so fast loads never flash. Static blocks by design: the one
 * sanctioned motion loop is the attention pulse (S-65/S-74). */
import { useEffect, useState } from 'react'

const GRACE_MS = 150

/** True once `loading` has held for the grace window; resets when it clears. */
export function useDelayedFlag(loading: boolean, delayMs = GRACE_MS): boolean {
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!loading) {
      setShow(false)
      return
    }
    const t = setTimeout(() => setShow(true), delayMs)
    return () => clearTimeout(t)
  }, [loading, delayMs])
  return show
}

/** One skeleton block — size it with className/style to match the region. */
export const Skeleton = ({ className = '', style }: { className?: string; style?: React.CSSProperties }) => (
  <div className={`skel ${className}`} style={style} aria-hidden />
)
