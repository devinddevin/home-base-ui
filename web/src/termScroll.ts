// S-79: jump-to-bottom pill policy — pure counting, apart from xterm.
// `anchorBaseY` is the scrollback base captured while the viewport was last
// at the bottom; once the user scrolls up, every line the base advances is a
// line they haven't seen.
export const newLinesBelow = (atBottom: boolean, baseY: number, anchorBaseY: number): number =>
  atBottom ? 0 : Math.max(0, baseY - anchorBaseY)
