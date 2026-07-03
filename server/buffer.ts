/** Ring buffer for pty output with absolute stream offsets.
 *
 * S-6 promises reattach replays "at least the last 5,000 buffered lines", so
 * eviction is line-aware: a chunk is only dropped while the remaining chunks
 * still hold `minLines` newlines — unless `hardCap` bytes is exceeded, which
 * always wins (a defense against pathological newline-free streams). */

export interface BufferLimits {
  /** soft byte cap — evict down to this when the line minimum allows */
  cap: number
  /** never evict below this many retained newlines (S-6's 5000) */
  minLines: number
  /** absolute byte ceiling — overrides the line minimum */
  hardCap: number
}

export const DEFAULT_LIMITS: BufferLimits = {
  cap: 2 * 1024 * 1024,
  minLines: 5000,
  hardCap: 8 * 1024 * 1024,
}

const countNewlines = (b: Buffer): number => {
  let n = 0
  for (let i = 0; i < b.length; i++) if (b[i] === 0x0a) n++
  return n
}

export class OutputBuffer {
  private chunks: Buffer[] = []
  private chunkLines: number[] = []
  private size = 0
  private lines = 0
  /** absolute stream offset of the first buffered byte */
  private startOffset = 0
  /** absolute stream offset just past the last byte ever written */
  total = 0

  constructor(private readonly limits: BufferLimits = DEFAULT_LIMITS) {}

  get start(): number { return this.startOffset }

  push(b: Buffer): void {
    this.chunks.push(b)
    this.chunkLines.push(countNewlines(b))
    this.size += b.length
    this.total += b.length
    this.lines += this.chunkLines.at(-1)!
    while (this.chunks.length > 1 && this.shouldEvict()) {
      const dropped = this.chunks.shift()!
      this.lines -= this.chunkLines.shift()!
      this.size -= dropped.length
      this.startOffset += dropped.length
    }
    // hardCap always wins, even against a single oversized chunk: keep its tail.
    if (this.chunks.length === 1 && this.size > this.limits.hardCap) {
      const only = this.chunks[0]!
      const cut = only.length - this.limits.hardCap
      this.chunks[0] = only.subarray(cut)
      this.chunkLines[0] = countNewlines(this.chunks[0])
      this.lines = this.chunkLines[0]
      this.size -= cut
      this.startOffset += cut
    }
  }

  private shouldEvict(): boolean {
    if (this.size > this.limits.hardCap) return true
    if (this.size <= this.limits.cap) return false
    return this.lines - this.chunkLines[0]! >= this.limits.minLines
  }

  /** S-71 Clear: drop every buffered byte but keep the absolute offset
   * monotonic — attached clients track stream offsets, so clearing must
   * look like eviction (start jumps to total), never like a rewind. */
  clear(): void {
    this.chunks = []
    this.chunkLines = []
    this.size = 0
    this.lines = 0
    this.startOffset = this.total
  }

  /** Buffered bytes from absolute offset `offset`, clamped to what survives. */
  readFrom(offset: number): Buffer {
    const from = Math.min(Math.max(offset, this.startOffset), this.total)
    if (from >= this.total) return Buffer.alloc(0)
    const parts: Buffer[] = []
    let pos = this.startOffset
    for (const c of this.chunks) {
      const end = pos + c.length
      if (end > from) parts.push(from > pos ? c.subarray(from - pos) : c)
      pos = end
    }
    return Buffer.concat(parts)
  }
}
