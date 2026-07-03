// S-78: URLs in terminal output are Ctrl-clickable — a plain click is a
// selection, never a navigation. Pure policy, unit-testable apart from the
// WebLinksAddon that invokes it.
export const openLinkIfModified = (
  e: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>,
  uri: string,
  open: (url: string) => void = url => window.open(url, '_blank', 'noopener,noreferrer'),
): void => {
  if (e.ctrlKey || e.metaKey) open(uri)
}
