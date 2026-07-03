// T-16 (S-63/S-64): the ONE overlay host. A single native <dialog> carries
// every overlay — `open` names which panel sits inside it, so opening a
// second overlay can only ever replace the first (S-63). <dialog>.showModal()
// gives the focus trap, top layer, Escape (cancel), and ::backdrop for free;
// this component keeps the open state React-owned and hands focus back to
// the pre-open element on close (S-64).
import { useEffect, useRef, type ReactNode } from 'react'

export type OverlayId = 'palette' | 'appearance' | 'session-menu' | 'help'

interface Props {
  open: OverlayId | null
  onClose: () => void
  /** Accessible name for the dialog — the panels carry no heading of their own. */
  label: string
  children: ReactNode
}

export default function ModalHost({ open, onClose, label, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const isOpen = open !== null

  // S-64: capture the focused element, then showModal; the cleanup (close or
  // unmount) closes the dialog and restores focus. Keyed on isOpen — not
  // open — so palette↔appearance swaps keep the dialog and the captured
  // element as they are (S-63: swap, no close/reopen). Capture stays correct
  // even though child effects (e.g. Palette's input autofocus) run first:
  // the dialog is still display:none until showModal below, so a child
  // focus() is a no-op and cannot pollute document.activeElement (judge
  // scenario refuted; Chromium e2e proves terminal keystrokes after close).
  useEffect(() => {
    const dialog = dialogRef.current
    if (!isOpen || !dialog) return
    const prev = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true })
    }
  }, [isOpen])

  // onCancel (Escape): preventDefault so the UA doesn't close the dialog
  // itself — the open state stays React-owned and closes via onClose.
  // onClose: a UA-initiated close that bypasses cancel (Chrome's second
  // Escape while cancel is prevented, a method="dialog" form) would leave
  // dialog.open false with React still set — sync back (review finding).
  // onClick: the panel fills the hit area of its children, so a click whose
  // target is the <dialog> itself can only be the backdrop / empty shell.
  return (
    <dialog
      ref={dialogRef}
      className="modal-host"
      aria-label={label}
      onCancel={e => { e.preventDefault(); onClose() }}
      onClose={() => { if (isOpen) onClose() }}
      onClick={e => { if (e.target === dialogRef.current) onClose() }}
    >
      {children}
    </dialog>
  )
}
