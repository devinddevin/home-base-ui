// @vitest-environment jsdom
// S-71: the session context menu offers Kill, Restart, Rename, and Clear
// buffer; rename swaps to an inline input and submits on Enter.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionInfo } from './api.js'
import SessionMenu from './SessionMenu.js'

afterEach(cleanup)

const session: SessionInfo = { id: 's1', kind: 'bash', cwd: '/p/app', status: 'running' }

const renderMenu = (over: Partial<SessionInfo> = {}) => {
  const on = { kill: vi.fn(), restart: vi.fn(), rename: vi.fn(), clear: vi.fn() }
  render(
    <SessionMenu
      session={{ ...session, ...over }}
      pos={{ x: 40, y: 40 }}
      onKill={on.kill}
      onRestart={on.restart}
      onRename={on.rename}
      onClear={on.clear}
    />,
  )
  return on
}

describe('S-71: the session lifecycle menu', () => {
  it('S-71: offers Kill, Restart, Rename, and Clear buffer, wired through', () => {
    const on = renderMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Kill/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Restart/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Clear buffer/ }))
    expect(on.kill).toHaveBeenCalledOnce()
    expect(on.restart).toHaveBeenCalledOnce()
    expect(on.clear).toHaveBeenCalledOnce()
    expect(screen.getByRole('menuitem', { name: /^Rename/ })).toBeTruthy()
  })

  it('S-71/S-72: Rename swaps to an input seeded with the current rename and submits on Enter', () => {
    const on = renderMenu({ name: 'old name' })
    fireEvent.click(screen.getByRole('menuitem', { name: /^Rename/ }))
    const input = screen.getByPlaceholderText(/New name/) as HTMLInputElement
    expect(input.value).toBe('old name')
    fireEvent.change(input, { target: { value: 'build watcher' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(on.rename).toHaveBeenCalledWith('build watcher')
  })

  it('S-72: the menu header shows the session label (rename > title > product)', () => {
    renderMenu({ title: 'vim SPEC.md' })
    expect(screen.getByText('vim SPEC.md')).toBeTruthy()
  })
})
