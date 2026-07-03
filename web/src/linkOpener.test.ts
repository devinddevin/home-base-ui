// S-78: links activate on Ctrl(/Cmd)+click only — plain clicks select text.
import { describe, expect, it, vi } from 'vitest'
import { openLinkIfModified } from './linkOpener.js'

describe('S-78: Ctrl-click link policy', () => {
  it('S-78: ctrl or meta opens; a plain click never does', () => {
    const open = vi.fn()
    openLinkIfModified({ ctrlKey: false, metaKey: false }, 'https://x', open)
    expect(open).not.toHaveBeenCalled()
    openLinkIfModified({ ctrlKey: true, metaKey: false }, 'https://x', open)
    openLinkIfModified({ ctrlKey: false, metaKey: true }, 'https://y', open)
    expect(open.mock.calls.map(c => c[0])).toEqual(['https://x', 'https://y'])
  })
})
