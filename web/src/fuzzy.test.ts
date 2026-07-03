// S-10: typing fuzzy-matches palette entries — subsequence match with sane
// ranking so 3 chars reliably reach the intended project.
import { describe, expect, it } from 'vitest'
import { fuzzyScore } from './fuzzy.js'

describe('S-10: fuzzy matching', () => {
  it('S-10: subsequences match, non-subsequences do not', () => {
    expect(fuzzyScore('hbu', 'home-base-ui')).not.toBeNull()
    expect(fuzzyScore('hui', 'home-base-ui')).not.toBeNull()
    expect(fuzzyScore('xyz', 'home-base-ui')).toBeNull()
    expect(fuzzyScore('home-base-ui-extra', 'home-base-ui')).toBeNull()
  })

  it('S-10: matching is case-insensitive', () => {
    expect(fuzzyScore('HBU', 'home-base-ui')).not.toBeNull()
    expect(fuzzyScore('claude', 'Launch Claude in home-base')).not.toBeNull()
  })

  it('S-10: an empty query matches everything (palette starts full)', () => {
    expect(fuzzyScore('', 'anything')).not.toBeNull()
  })

  it('S-10: contiguous and early matches outrank scattered ones', () => {
    const contiguous = fuzzyScore('base', 'home-base-ui')!
    const scattered = fuzzyScore('bsui', 'home-base-ui')!
    expect(contiguous).toBeGreaterThan(scattered)
    const prefix = fuzzyScore('home', 'home-base-ui')!
    const mid = fuzzyScore('base', 'home-base-ui')!
    expect(prefix).toBeGreaterThan(mid)
  })
})
