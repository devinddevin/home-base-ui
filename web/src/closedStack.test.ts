// S-85: last-10 closed-tab stack — LIFO, capped, null-tolerant.
import { describe, expect, it } from 'vitest'
import type { TabDescriptor } from './api.js'
import { popClosed, pushClosed } from './closedStack.js'

const sess = (cwd: string): TabDescriptor => ({ kind: 'session', spawnKind: 'bash', cwd })

describe('S-85: closed-tab stack', () => {
  it('S-85: most recently closed pops first', () => {
    let s: TabDescriptor[] = []
    s = pushClosed(s, sess('/p/a'))
    s = pushClosed(s, sess('/p/b'))
    const { rest, top } = popClosed(s)
    expect(top).toEqual(sess('/p/b'))
    expect(popClosed(rest).top).toEqual(sess('/p/a'))
  })

  it('S-85: the stack holds the last 10 — older entries fall off', () => {
    let s: TabDescriptor[] = []
    for (let i = 0; i < 13; i++) s = pushClosed(s, sess(`/p/${i}`))
    expect(s).toHaveLength(10)
    expect(popClosed(s).top).toEqual(sess('/p/12'))
    expect(s[0]).toEqual(sess('/p/3'))
  })

  it('S-85: untranslatable closes (null descriptor) are skipped; empty pops are null', () => {
    expect(pushClosed([], null)).toEqual([])
    expect(popClosed([]).top).toBeNull()
  })
})
