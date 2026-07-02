/** S-3 phase detection: read specs/ artifacts, classify bottom-up (latest
 * phase whose evidence exists wins). "Filled" means the file meaningfully
 * differs from its scaffold template; when the template can't be read
 * (drift, moved home-base), fall back to the placeholder idiom — unfilled
 * template bodies are _italic_ or a lone <angle-bracket> token. */
import fs from 'node:fs/promises'
import path from 'node:path'
import type { ArtifactState, ArtifactsInfo, Phase } from './types.js'

const read = async (p: string): Promise<string | null> => {
  try { return await fs.readFile(p, 'utf8') } catch { return null }
}

/** Normalize away what new-project.sh substitutes so a scaffold compares
 * equal to its template regardless of project name or stack. '@' is an
 * arbitrary sentinel; both sides get the identical treatment, so a literal
 * '@' in content stays symmetric. Backticked tokens must collapse on BOTH
 * sides: the template holds `{{STACK}}`, the scaffold holds `node-ts`. */
const normalize = (text: string, name: string): string =>
  text
    .replaceAll('{{PROJECT_NAME}}', '@')
    .replaceAll('{{STACK}}', '@')
    .replaceAll(name, '@')
    .replace(/`[^`\n]*`/g, '@')
    .trim()

/** Spec/story ID entry: a list item (dash/star/ordered), optional checkbox,
 * then the ID — bold is the template idiom but not required. Bare non-list
 * mentions stay excluded (see architecture.md: raw ID hits rejected).
 * Captures: [1] checkbox char (undefined = no checkbox), [2] the full ID,
 * [3] ID kind, [4] the rest of the line (title/body). */
const ID_LINE = /^(?:[-*]|\d+\.)\s*(?:\[([ xX])\]\s*)?(?:\*\*)?(([ST])-\d+)(?:\*\*)?\s*(?:[—–-]+\s*)?(.*)$/

/** Template examples keep the placeholder idiom: an _italic_ body, or a
 * title that is a single <token> (`**T-1 — <title>**`). A real title that
 * merely mentions <angle-brackets> is not a placeholder. */
const isPlaceholderBody = (rest: string): boolean => {
  const body = rest.replace(/\*\*\s*$/, '').trim()
  return /^_.*_\.?$/.test(body) || /^<[^>]+>$/.test(body)
}

interface IdLine { checked: boolean | null; id: string; title: string }

const realIdLines = (text: string | null, kind: 'S' | 'T'): IdLine[] => {
  const out: IdLine[] = []
  for (const raw of (text ?? '').split('\n')) {
    const m = raw.trim().match(ID_LINE)
    if (!m || m[3] !== kind || isPlaceholderBody(m[4] ?? '')) continue
    out.push({
      checked: m[1] === undefined ? null : m[1].toLowerCase() === 'x',
      id: m[2]!,
      title: (m[4] ?? '').replace(/\*\*/g, '').trim(),
    })
  }
  return out
}

/** Drift fallback only: any content line that isn't heading/quote scaffold,
 * an _italic_ placeholder body, or a bare "Label: `token`" scaffold bullet
 * counts as real. Best-effort — template prose without placeholder markers
 * reads as filled, which skews early phases optimistic (see architecture.md). */
const filledByMarkers = (text: string): boolean =>
  text.split('\n').some(l => {
    const t = l.trim().replace(/`[^`\n]*`/g, '@')
    if (t === '' || t.startsWith('#') || t.startsWith('>')) return false
    if (/_[^_]+_\.?\s*$/.test(t)) return false
    if (/^[-*]?\s*(\*\*)?[\w /&]+:?(\*\*)?:?\s*@$/.test(t)) return false
    return true
  })

async function isFilled(text: string | null, templatePath: string, name: string): Promise<boolean> {
  if (text === null) return false
  const tpl = await read(templatePath)
  if (tpl !== null) return normalize(text, name) !== normalize(tpl, name)
  return filledByMarkers(text)
}

export interface SpecsAnalysis {
  phase: Phase
  /** Real T-n counts for progress display; null when there are none. */
  storiesDone: number | null
  storiesTotal: number | null
}

export async function analyzeSpecs(dir: string, templatesSpecsDir: string): Promise<SpecsAnalysis> {
  const untracked: SpecsAnalysis = { phase: 'untracked', storiesDone: null, storiesTotal: null }
  const specs = path.join(dir, 'specs')
  try {
    if (!(await fs.stat(specs)).isDirectory()) return untracked
  } catch { return untracked }

  const name = path.basename(dir)
  const [prd, arch, spec, stories] = await Promise.all([
    read(path.join(specs, 'PRD.md')),
    read(path.join(specs, 'architecture.md')),
    read(path.join(specs, 'SPEC.md')),
    read(path.join(specs, 'stories.md')),
  ])

  const storyLines = realIdLines(stories, 'T')
  if (storyLines.length > 0) {
    // S-3: "all T-n checked" — a real T-n without a checkbox is not checked
    const done = storyLines.filter(l => l.checked === true).length
    return {
      phase: done === storyLines.length ? 'verify' : 'execute',
      storiesDone: done,
      storiesTotal: storyLines.length,
    }
  }
  const prePlanPhase = async (): Promise<Phase> => {
    if (realIdLines(spec, 'S').length > 0) return 'plan'
    if (await isFilled(arch, path.join(templatesSpecsDir, 'architecture.md'), name)) return 'spec'
    if (await isFilled(prd, path.join(templatesSpecsDir, 'PRD.md'), name)) return 'design'
    return 'idea'
  }
  return { phase: await prePlanPhase(), storiesDone: null, storiesTotal: null }
}

export async function detectPhase(dir: string, templatesSpecsDir: string): Promise<Phase> {
  return (await analyzeSpecs(dir, templatesSpecsDir)).phase
}

/** S-4: per-artifact detail for the homepage pipeline. Null = untracked (S-21).
 * Prose artifacts compare against their template; ID artifacts are "filled"
 * once they hold at least one real (non-placeholder) S-n / T-n. */
export async function analyzeArtifacts(
  dir: string, templatesSpecsDir: string,
): Promise<ArtifactsInfo | null> {
  const specs = path.join(dir, 'specs')
  try {
    if (!(await fs.stat(specs)).isDirectory()) return null
  } catch { return null }

  const name = path.basename(dir)
  const [prd, arch, spec, stories] = await Promise.all([
    read(path.join(specs, 'PRD.md')),
    read(path.join(specs, 'architecture.md')),
    read(path.join(specs, 'SPEC.md')),
    read(path.join(specs, 'stories.md')),
  ])
  const proseState = async (text: string | null, tplName: string): Promise<ArtifactState> =>
    text === null
      ? 'missing'
      : (await isFilled(text, path.join(templatesSpecsDir, tplName), name)) ? 'filled' : 'template'
  const idState = (text: string | null, lines: IdLine[]): ArtifactState =>
    text === null ? 'missing' : lines.length > 0 ? 'filled' : 'template'

  const specLines = realIdLines(spec, 'S')
  const storyLines = realIdLines(stories, 'T')
  const next = storyLines.find(l => l.checked !== true)
  return {
    prd: await proseState(prd, 'PRD.md'),
    architecture: await proseState(arch, 'architecture.md'),
    spec: idState(spec, specLines),
    stories: idState(stories, storyLines),
    specCount: specLines.length,
    nextStory: next ? (next.title ? `${next.id} — ${next.title}` : next.id) : null,
  }
}
