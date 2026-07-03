/** S-69: the bundled inline-SVG icon set — every chrome glyph renders from
 * here, never from font characters. Hand-written Lucide-style paths on a
 * 24-unit grid (stroke 1.75, round caps/joins, currentColor) so they stay
 * crisp at the 14px default. One `d` per icon; dots are zero-length `h.01`
 * subpaths that the round linecap paints. Decorative by default
 * (aria-hidden); pass `label` to expose an accessible name (role="img"). */

export const PATHS = {
  home: 'M3 10.5 12 3l9 7.5M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5M10 21v-6h4v6',
  terminal: 'm4 5 6 6-6 6M12 19h8',
  sparkle: 'M12 3l1.9 5.7a2 2 0 0 0 1.4 1.4L21 12l-5.7 1.9a2 2 0 0 0-1.4 1.4L12 21l-1.9-5.7a2 2 0 0 0-1.4-1.4L3 12l5.7-1.9a2 2 0 0 0 1.4-1.4z',
  'file-text': 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6',
  plus: 'M12 5v14M5 12h14',
  palette: 'M12 22A10 10 0 1 1 22 12c0 2.5-1.6 3.5-3.3 3.5h-2.2a2.5 2.5 0 0 0-1.9 4.1c.6.7.2 2.4-2.6 2.4zM7.5 10.5h.01M12 7.5h.01M16.5 10.5h.01',
  x: 'M18 6 6 18M6 6l12 12',
  play: 'M7 4.8v14.4a.5.5 0 0 0 .76.43l11.8-7.2a.5.5 0 0 0 0-.86L7.76 4.37A.5.5 0 0 0 7 4.8z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  help: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM9.3 9a2.8 2.8 0 0 1 5.4 1c0 1.8-2.7 2.2-2.7 3.5M12 17h.01',
  'chevron-up': 'm6 14.5 6-6 6 6',
  'chevron-down': 'm6 9.5 6 6 6-6',
  'arrow-down': 'M12 4.5v15m0 0 6-6m-6 6-6-6',
  // split / circle-dot / chevron-left arrive with the stories that consume
  // them (T-18/T-19) — no dead icons, same rule as no dead tokens
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 14, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size}
      fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round"
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
