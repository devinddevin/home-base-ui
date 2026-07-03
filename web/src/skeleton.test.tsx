// @vitest-environment jsdom
// S-89: skeletons appear only after the ~150 ms grace window — a fast load
// must never flash one.
import { cleanup, render, screen, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Skeleton, useDelayedFlag } from './skeleton.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function Probe({ loading }: { loading: boolean }) {
  const show = useDelayedFlag(loading)
  return show ? <Skeleton className="probe" /> : <span>content</span>
}

describe('S-89: skeleton grace window', () => {
  it('S-89: nothing shows before 150 ms; the skeleton appears after', () => {
    render(<Probe loading />)
    expect(screen.getByText('content')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(160) })
    expect(document.querySelector('.skel.probe')).toBeTruthy()
  })

  it('S-89: a load finishing inside the window never flashes a skeleton', () => {
    const { rerender } = render(<Probe loading />)
    act(() => { vi.advanceTimersByTime(100) })
    rerender(<Probe loading={false} />)
    act(() => { vi.advanceTimersByTime(500) })
    expect(document.querySelector('.skel')).toBeNull()
    expect(screen.getByText('content')).toBeTruthy()
  })
})
