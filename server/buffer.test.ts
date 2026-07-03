import { describe, expect, it } from 'vitest'
import { OutputBuffer } from './buffer.js'

const line = (n: number, width = 10) => Buffer.from(`L${n}`.padEnd(width - 1, 'x') + '\n')

describe('S-6: OutputBuffer keeps at least 5000 lines through eviction', () => {
  it('byte cap alone does not evict below the line minimum', () => {
    // cap of 1000 bytes but a 100-line minimum: pushing 200 10-byte lines
    // must retain ≥100 lines even though that is 2× the byte cap.
    const buf = new OutputBuffer({ cap: 1000, minLines: 100, hardCap: 100_000 })
    for (let i = 1; i <= 200; i++) buf.push(line(i))
    const kept = buf.readFrom(0).toString().split('\n').filter(Boolean)
    expect(kept.length).toBeGreaterThanOrEqual(100)
    expect(kept.at(-1)).toContain('L200')
  })

  it('evicts down to the byte cap once the line minimum is satisfied', () => {
    const buf = new OutputBuffer({ cap: 1000, minLines: 10, hardCap: 100_000 })
    for (let i = 1; i <= 500; i++) buf.push(line(i))
    const size = buf.readFrom(0).length
    expect(size).toBeLessThanOrEqual(1000 + 10) // cap plus at most one chunk of slack
  })

  it('hard byte ceiling wins over the line minimum (pathological giant lines)', () => {
    const buf = new OutputBuffer({ cap: 1000, minLines: 100, hardCap: 5000 })
    for (let i = 1; i <= 100; i++) buf.push(Buffer.alloc(1000, 0x61)) // no newlines
    expect(buf.readFrom(0).length).toBeLessThanOrEqual(5000 + 1000)
  })

  it('hard ceiling holds even for a single oversized chunk', () => {
    const buf = new OutputBuffer({ cap: 1000, minLines: 100, hardCap: 5000 })
    buf.push(Buffer.alloc(50_000, 0x61))
    expect(buf.readFrom(0).length).toBeLessThanOrEqual(5000)
    // offsets must stay stream-absolute after the truncation
    expect(buf.start + buf.readFrom(0).length).toBe(buf.total)
    expect(buf.total).toBe(50_000)
  })

  it('readFrom returns exact suffixes by absolute offset and clamps to start', () => {
    const buf = new OutputBuffer({ cap: 1_000_000, minLines: 5000, hardCap: 8_000_000 })
    buf.push(Buffer.from('abcdef'))
    buf.push(Buffer.from('ghij'))
    expect(buf.readFrom(0).toString()).toBe('abcdefghij')
    expect(buf.readFrom(4).toString()).toBe('efghij')
    expect(buf.readFrom(10).length).toBe(0)
    expect(buf.total).toBe(10)
    expect(buf.start).toBe(0)
  })

  it('start reflects evicted bytes so callers can detect replay gaps', () => {
    const buf = new OutputBuffer({ cap: 30, minLines: 2, hardCap: 1000 })
    for (let i = 1; i <= 10; i++) buf.push(line(i))
    expect(buf.start).toBeGreaterThan(0)
    expect(buf.start + buf.readFrom(0).length).toBe(buf.total)
  })
})

describe('S-71: clear empties the buffer without rewinding offsets', () => {
  it('S-71: cleared bytes never replay; new output resumes at the same stream', () => {
    const buf = new OutputBuffer({ cap: 1_000_000, minLines: 5000, hardCap: 8_000_000 })
    buf.push(Buffer.from('secret scrollback\n'))
    const totalBefore = buf.total
    buf.clear()
    expect(buf.readFrom(0).length).toBe(0)
    expect(buf.total).toBe(totalBefore) // offsets stay monotonic
    expect(buf.start).toBe(totalBefore) // clear looks like eviction
    buf.push(Buffer.from('after\n'))
    expect(buf.readFrom(0).toString()).toBe('after\n')
  })
})
