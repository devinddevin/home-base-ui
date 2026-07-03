// @vitest-environment jsdom
// S-88: the help overlay lists the keyboard shortcuts and the dot legend.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import Help from './Help.js'

afterEach(cleanup)

describe('S-88: help overlay content', () => {
  it('S-88: every shortcut family and the full dot legend render', () => {
    render(<Help />)
    for (const key of ['Ctrl+K', 'Alt+1…9', 'Alt+W', 'Alt+0', 'Alt+T', 'Alt+J', 'Ctrl+Shift+F', 'Ctrl+/']) {
      expect(screen.getByText(key)).toBeTruthy()
    }
    for (const label of ['running', 'waiting for you (pulses)', 'idle', 'exited', 'new output since last viewed']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    // the legend renders the REAL dots, not descriptions of them
    expect(document.querySelectorAll('.dot[data-status]').length).toBe(4)
    expect(document.querySelectorAll('.act-dot').length).toBe(1)
  })
})
