// S-73: OSC 0/2 titles and OSC 7 cwd updates parsed out of pty output,
// resilient to sequences split across arbitrary chunk boundaries.
import { describe, expect, it } from 'vitest'
import { createOscParser } from './osc.js'

const collect = () => {
  const titles: string[] = []
  const cwds: string[] = []
  const p = createOscParser({ onTitle: t => titles.push(t), onCwd: c => cwds.push(c) })
  return { p, titles, cwds }
}

describe('S-73: OSC title and cwd parsing', () => {
  it('S-73: OSC 0 and OSC 2 both set the title, BEL- or ST-terminated', () => {
    const { p, titles } = collect()
    p.feed(Buffer.from('\x1b]0;first\x07 output \x1b]2;second\x1b\\ more'))
    expect(titles).toEqual(['first', 'second'])
  })

  it('S-73: OSC 7 file:// URLs update the cwd, decoded', () => {
    const { p, cwds } = collect()
    p.feed(Buffer.from('\x1b]7;file://host/home/devin/my%20dir\x07'))
    expect(cwds).toEqual(['/home/devin/my dir'])
  })

  it('S-73: a sequence split across chunks still parses', () => {
    const { p, titles, cwds } = collect()
    const whole = '\x1b]0;split title\x07\x1b]7;file:///home/devin\x07'
    for (const ch of whole) p.feed(Buffer.from(ch, 'latin1')) // one byte at a time
    expect(titles).toEqual(['split title'])
    expect(cwds).toEqual(['/home/devin'])
  })

  it('S-73: an ST terminator cut between its ESC and backslash still parses', () => {
    const { p, titles } = collect()
    p.feed(Buffer.from('\x1b]2;st split\x1b', 'latin1')) // ends mid-terminator
    p.feed(Buffer.from('\\ trailing output', 'latin1'))
    expect(titles).toEqual(['st split']) // review finding: this used to drop
  })

  it('S-73: a stray ESC after the payload aborts the sequence, not the parser', () => {
    const { p, titles } = collect()
    p.feed(Buffer.from('\x1b]0;aborted\x1b', 'latin1'))
    p.feed(Buffer.from('Zplain\x1b]0;next\x07', 'latin1'))
    expect(titles).toEqual(['next'])
  })

  it('S-73: UTF-8 payloads survive chunk boundaries inside a character', () => {
    const { p, titles } = collect()
    const bytes = Buffer.from('\x1b]0;héllo\x07', 'utf8')
    p.feed(bytes.subarray(0, 6)) // cuts é in half
    p.feed(bytes.subarray(6))
    expect(titles).toEqual(['héllo'])
  })

  it('S-73: untracked OSC codes and plain output emit nothing', () => {
    const { p, titles, cwds } = collect()
    p.feed(Buffer.from('plain text \x1b]633;A\x07 \x1b[31mred\x1b[0m'))
    expect(titles).toEqual([])
    expect(cwds).toEqual([])
  })

  it('S-73: non-file OSC 7 payloads are ignored', () => {
    const { p, cwds } = collect()
    p.feed(Buffer.from('\x1b]7;http://evil/etc\x07\x1b]7;not a url\x07'))
    expect(cwds).toEqual([])
  })

  it('S-73: titles are trimmed and capped', () => {
    const { p, titles } = collect()
    p.feed(Buffer.from(`\x1b]0;  padded  \x07\x1b]2;${'x'.repeat(500)}\x07`))
    expect(titles[0]).toBe('padded')
    expect(titles[1]!.length).toBe(120)
  })
})
