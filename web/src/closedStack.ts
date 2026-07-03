// S-85: the reopen-closed-tab stack — the last N closed tabs' descriptors,
// most recent on top. Pure LIFO; the App feeds it from closeTab and pops it
// through the placeholder restore path (a closed session comes back as a
// confirm-to-respawn placeholder, S-7 — never an auto-run).
import type { TabDescriptor } from './api.js'

const CAP = 10

export function pushClosed(stack: TabDescriptor[], d: TabDescriptor | null): TabDescriptor[] {
  if (!d) return stack // untranslatable tabs (e.g. scaffolds) aren't reopenable
  return [...stack, d].slice(-CAP)
}

export function popClosed(stack: TabDescriptor[]): { rest: TabDescriptor[]; top: TabDescriptor | null } {
  if (stack.length === 0) return { rest: stack, top: null }
  return { rest: stack.slice(0, -1), top: stack[stack.length - 1]! }
}
