import { useEffect } from 'react'

/** Shared poll loop: runs `fn` immediately and every `ms` — but only while
 * `active`. Hidden tabs stay mounted (S-6 durability), so pollers must gate
 * on pane visibility or every open tab polls forever. `fn` receives a live()
 * guard: false once the effect is torn down (unmount, deactivation, dep
 * change), so late resolutions must not set state. */
export function usePoll(
  fn: (live: () => boolean) => void | Promise<void>,
  ms: number,
  active: boolean,
  deps: unknown[],
): void {
  useEffect(() => {
    if (!active) return
    let stop = false
    const live = () => !stop
    void fn(live)
    const t = setInterval(() => void fn(live), ms)
    return () => {
      stop = true
      clearInterval(t)
    }
    // fn is intentionally fresh each render; poll identity lives in deps
  }, [active, ms, ...deps])
}
