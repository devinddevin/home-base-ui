/** S-10: case-insensitive subsequence match. Higher = better; null = no
 * match. Greedy leftmost matching; contiguous runs and word-boundary hits
 * (start, or after a separator) score extra, so "base" (contiguous) outranks
 * "bsui" (scattered) and prefixes win. */
const HIT = 1
const CONTIGUOUS = 3 // replaces HIT when the match extends the previous one
const WORD_BOUNDARY_BONUS = 2
const LATE_START_PENALTY = 0.5 // per char before the first hit

export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  if (q === '') return 0
  let score = 0
  let prev = -2
  let firstHit = -1
  for (const ch of q) {
    const idx = t.indexOf(ch, prev + 1)
    if (idx === -1) return null
    if (firstHit === -1) firstHit = idx
    score += idx === prev + 1 ? CONTIGUOUS : HIT
    if (idx === 0 || /[^a-z0-9]/.test(t[idx - 1]!)) score += WORD_BOUNDARY_BONUS
    prev = idx
  }
  return score - firstHit * LATE_START_PENALTY
}
