// @vitest-environment jsdom
// S-78: copy-on-select is a persisted Appearance toggle — the panel renders
// the stored state and reports flips to the owner (who persists them).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Appearance from './Appearance.js'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve({ custom: [], oldActive: null }),
  } as Response)))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderPanel = (copyOnSelect: boolean) => {
  const onToggle = vi.fn()
  render(
    <Appearance
      custom={[]} onThemes={() => {}} activeId="midnight" onPick={() => {}}
      copyOnSelect={copyOnSelect} onCopyOnSelect={onToggle}
    />,
  )
  return { onToggle, box: screen.getByRole('checkbox') as HTMLInputElement }
}

describe('S-78: the copy-on-select toggle', () => {
  it('S-78: renders the persisted state and reports a flip', () => {
    const { onToggle, box } = renderPanel(false)
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(onToggle).toHaveBeenCalledWith(true)
  })

  it('S-78: a stored true arrives checked and flips off', () => {
    const { onToggle, box } = renderPanel(true)
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    expect(onToggle).toHaveBeenCalledWith(false)
  })
})
