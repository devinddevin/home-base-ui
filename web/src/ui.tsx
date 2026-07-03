import type { HTMLAttributes } from 'react'

export type ChipTone = 'accent' | 'ok' | 'warn' | 'bad' | 'neutral'

/** T-15 (S-60): the one chip shape. Tone picks the token trio (text /
 * tint background / tint border) in shell.css via [data-tone]; callers never
 * restyle colors, only layout via className. */
export function Chip({
  tone = 'neutral', className, children, ...rest
}: { tone?: ChipTone } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={`chip${className ? ' ' + className : ''}`} data-tone={tone} {...rest}>
      {children}
    </span>
  )
}
