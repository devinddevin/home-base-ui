/** S-73: pull program-set titles (OSC 0/2) and cwd updates (OSC 7) out of a
 * pty byte stream. Sequences may split anywhere across chunks, so the parser
 * carries the unterminated tail between feeds; matching runs on a latin1
 * view (byte-faithful) while payloads decode as UTF-8 from the raw bytes. */

export interface OscEvents {
  onTitle?: (title: string) => void
  onCwd?: (path: string) => void
}

// ESC ] code ; payload (BEL | ESC \)  — payloads cannot contain ESC or BEL
// eslint-disable-next-line no-control-regex -- control bytes ARE the grammar
const OSC_RE = /\x1b\]([02]|7);([^\x07\x1b]*)(?:\x07|\x1b\\)/g
// an ESC] opener (for a code we track) whose terminator hasn't arrived yet —
// including a payload cut between the ESC and \ of an ST terminator
// eslint-disable-next-line no-control-regex -- control bytes ARE the grammar
const PARTIAL_RE = /\x1b(?:\](?:[027](?:;[^\x07\x1b]*\x1b?)?)?)?$/
const CARRY_CAP = 4096
const TITLE_CAP = 120

/** file://host/path → decoded absolute path (OSC 7's payload shape). */
function cwdFromUri(payload: string): string | null {
  try {
    const url = new URL(payload)
    if (url.protocol !== 'file:') return null
    const p = decodeURIComponent(url.pathname)
    return p.startsWith('/') ? p : null
  } catch {
    return null
  }
}

export function createOscParser(ev: OscEvents) {
  let carry: Buffer = Buffer.alloc(0)
  return {
    feed(chunk: Buffer): void {
      const buf = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk
      const s = buf.toString('latin1')
      let lastEnd = 0
      for (const m of s.matchAll(OSC_RE)) {
        lastEnd = m.index + m[0].length
        // decode the payload from the original bytes — latin1 mangles UTF-8
        const start = m.index + 2 + m[1]!.length + 1 // ESC ] code ;
        const payload = buf.subarray(start, start + m[2]!.length).toString('utf8')
        if (m[1] === '7') {
          const cwd = cwdFromUri(payload)
          if (cwd) ev.onCwd?.(cwd)
        } else {
          ev.onTitle?.(payload.trim().slice(0, TITLE_CAP))
        }
      }
      // keep only an unterminated opener; anything else is done with
      const rest = s.slice(lastEnd)
      const partial = PARTIAL_RE.exec(rest)
      carry = partial && partial[0].length > 0
        ? buf.subarray(lastEnd + partial.index)
        : Buffer.alloc(0)
      if (carry.length > CARRY_CAP) carry = Buffer.alloc(0) // runaway payload — drop it
    },
  }
}
