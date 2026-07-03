/** S-10: case-insensitive subsequence match. Higher = better; null = no
 * match. Greedy leftmost matching; contiguous runs and word-boundary hits
 * (start, or after a separator) score extra, so "base" (contiguous) outranks
 * "bsui" (scattered) and prefixes win. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  if (q === '') return 0
  let score = 0
  let prev = -2
  let from = 0
  for (const ch of q) {
    const idx = t.indexOf(ch, from)
    if (idx === -1) return null
    score += idx === prev + 1 ? 3 : 1
    if (idx === 0 || /[^a-z0-9]/.test(t[idx - 1]!)) score += 2
    prev = idx
    from = idx + 1
  }
  // earlier first-hit reads as more intentional
  return score - (t.indexOf(q[0]!) * 0.5)
}
