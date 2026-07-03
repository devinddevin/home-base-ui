// @vitest-environment jsdom
// S-12: the preview renders markdown and re-renders within 2 s of the file
// changing on disk (1 s poll against the served mtime).
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Preview, { PREVIEW_POLL_MS } from './Preview.js'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const serve = (docs: Array<{ content: string; mtime: number }>) => {
  let i = 0
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => docs[Math.min(i++, docs.length - 1)],
  })))
}

describe('S-12: markdown preview', () => {
  it('S-12: renders headings and emphasis from the spec file', async () => {
    serve([{ content: '# Spec\n\n- **S-1** — behavior one\n', mtime: 1 }])
    render(<Preview name="app" root="projects" file="SPEC.md" active />)
    expect(await screen.findByRole('heading', { name: 'Spec' })).toBeTruthy()
    expect(screen.getByText('S-1')).toBeTruthy()
  })

  it('S-12: re-renders when the served mtime changes, within the 2 s budget', async () => {
    vi.useFakeTimers()
    serve([
      { content: '# Old title', mtime: 1 },
      { content: '# Old title', mtime: 1 },
      { content: '# New title', mtime: 2 },
    ])
    render(<Preview name="app" root="projects" file="SPEC.md" active />)
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(screen.getByRole('heading', { name: 'Old title' })).toBeTruthy()

    await act(async () => { await vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS + 10) }) // same mtime — no change
    await act(async () => { await vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS + 10) }) // new mtime — re-render
    expect(screen.getByRole('heading', { name: 'New title' })).toBeTruthy()
    expect(PREVIEW_POLL_MS * 2).toBeLessThanOrEqual(2000 + PREVIEW_POLL_MS) // poll fits the 2 s budget
  })

  it('S-12: script content is sanitized out of the rendered preview', async () => {
    serve([{ content: 'hello <script>window.pwned = true</script> world', mtime: 1 }])
    render(<Preview name="app" root="projects" file="SPEC.md" active />)
    await screen.findByText(/hello/)
    expect(document.querySelector('script')).toBeNull()
    expect((window as unknown as { pwned?: boolean }).pwned).toBeUndefined()
  })
})
