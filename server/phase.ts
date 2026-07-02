/** S-3 phase detection: read specs/ artifacts, classify bottom-up (latest
 * phase whose evidence exists wins). "Filled" means the file meaningfully
 * differs from its scaffold template; when the template can't be read
 * (drift, moved home-base), fall back to the placeholder idiom — unfilled
 * template bodies are _italic_ or carry <angle-bracket> tokens. */
import fs from 'node:fs/promises'
import path from 'node:path'
import type { Phase } from './types.js'

const read = async (p: string): Promise<string | null> => {
  try { return await fs.readFile(p, 'utf8') } catch { return null }
}

/** Normalize away what new-project.sh substitutes, so a scaffold compares
 * equal to its template regardless of project name or stack. */
const normalize = (text: string, name: string): string =>
  text
    .replaceAll('{{PROJECT_NAME}}', '@')
    .replaceAll('{{STACK}}', '@')
    .replaceAll(name, '@')
    .replace(/`[a-z-]+`/g, '@') // stack name lands inside backticks in some templates
    .trim()

const isPlaceholderLine = (line: string): boolean =>
  /_[^_]+_\.?\s*$/.test(line.trim()) || /<[^>]+>/.test(line)

/** Content lines that carry real (non-scaffold) information. */
const filledByMarkers = (text: string): boolean =>
  text.split('\n').some(l => {
    const t = l.trim()
    if (t === '' || t.startsWith('#') || t.startsWith('>')) return false
    if (/^##?#?\s/.test(t)) return false
    return !isPlaceholderLine(t)
  })

async function isFilled(text: string | null, templatePath: string, name: string): Promise<boolean> {
  if (text === null) return false
  const tpl = await read(templatePath)
  if (tpl !== null) return normalize(text, name) !== normalize(tpl, name)
  return filledByMarkers(text)
}

/** Real spec/story IDs: bullet lines carrying the ID whose body isn't a
 * template example (template examples keep the placeholder idiom). */
const realIdLines = (text: string | null, kind: 'S' | 'T'): string[] =>
  (text ?? '')
    .split('\n')
    .filter(l => new RegExp(`^- (\\[[ x]\\] )?\\*\\*${kind}-\\d+`).test(l.trim()))
    .filter(l => !isPlaceholderLine(l))

export async function detectPhase(dir: string, templatesSpecsDir: string): Promise<Phase> {
  const specs = path.join(dir, 'specs')
  try { await fs.access(specs) } catch { return 'untracked' }

  const name = path.basename(dir)
  const [prd, arch, spec, stories] = await Promise.all([
    read(path.join(specs, 'PRD.md')),
    read(path.join(specs, 'architecture.md')),
    read(path.join(specs, 'SPEC.md')),
    read(path.join(specs, 'stories.md')),
  ])

  const storyLines = realIdLines(stories, 'T')
  if (storyLines.length > 0) {
    const boxed = storyLines.filter(l => /^- \[[ x]\]/.test(l.trim()))
    if (boxed.length > 0 && boxed.every(l => l.trim().startsWith('- [x]'))) return 'verify'
    return 'execute'
  }
  if (realIdLines(spec, 'S').length > 0) return 'plan'
  if (await isFilled(arch, path.join(templatesSpecsDir, 'architecture.md'), name)) return 'spec'
  if (await isFilled(prd, path.join(templatesSpecsDir, 'PRD.md'), name)) return 'design'
  return 'idea'
}
