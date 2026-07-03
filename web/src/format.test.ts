// S-72: session labels use product names, never raw spawn kinds, and a
// manual rename wins for the session's lifetime; S-73: a program-set OSC
// title beats the derived label but loses to a rename.
import { describe, expect, it } from 'vitest'
import { ageOf, labelFor, productName, titleFor } from './format.js'

describe('S-72: product naming', () => {
  it('S-72: every spawn kind maps to a product name', () => {
    expect(productName('bash')).toBe('Terminal')
    expect(productName('claude')).toBe('Claude Code')
    expect(productName('task')).toBe('Task')
    expect(productName('scaffold')).toBe('Scaffold')
  })

  it('S-72: derived titles carry the product name and directory', () => {
    expect(titleFor('bash', '/home/devin/projects/app')).toBe('Terminal · app')
    expect(titleFor('claude', '/home/devin')).toBe('Claude Code · devin')
  })
})

describe('S-86: result recency', () => {
  it('S-86: coarse human units, never negative', () => {
    expect(ageOf(1000, 30_000)).toBe('just now')
    expect(ageOf(0, 120_000)).toBe('2m ago')
    expect(ageOf(0, 7_200_000)).toBe('2h ago')
    expect(ageOf(0, 172_800_000)).toBe('2d ago')
    expect(ageOf(5000, 1000)).toBe('just now') // clock skew clamps
  })
})

describe('S-72/S-73: label precedence', () => {
  const base = { kind: 'bash', cwd: '/p/app' }
  it('S-73: an OSC title beats the derived label', () => {
    expect(labelFor({ ...base, title: 'vim SPEC.md' })).toBe('vim SPEC.md')
  })
  it('S-72: a manual rename beats everything', () => {
    expect(labelFor({ ...base, title: 'vim SPEC.md', name: 'spec editing' })).toBe('spec editing')
  })
  it('S-72: with neither, the product-name default applies', () => {
    expect(labelFor(base)).toBe('Terminal · app')
    expect(labelFor({ ...base, title: null, name: null })).toBe('Terminal · app')
  })
})
