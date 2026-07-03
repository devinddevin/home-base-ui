// S-82: fit/resize policy for panes — pure, so the rule is testable apart
// from xterm. A hidden pane must never push a resize to its pty (the fit
// would measure a display:none box and garble the program's idea of its
// size); a shown pane syncs only real, finite dimensions.
export const shouldSyncResize = (active: boolean, cols: number, rows: number): boolean =>
  active
  && Number.isFinite(cols) && Number.isFinite(rows)
  && cols > 1 && rows > 1
