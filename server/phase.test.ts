// S-3: fixture projects in known specs/ states produce all seven phases.
// Every fixture (including the reference templates) is created by the test —
// nothing here reads the dev machine's real ~/home-base or ~/projects.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { analyzeArtifacts, analyzeSpecs, detectPhase } from './phase.js'

let root: string
let templates: string

// Trimmed copies of templates/specs/*.md: same placeholder idiom ({{PROJECT_NAME}}
// substituted at scaffold time; unfilled bodies are _italic_ or contain <tokens>).
const TPL = {
  'PRD.md': `# PRD — {{PROJECT_NAME}}

## Problem
_What hurts, for whom, and why now._

## Goal / non-goals
- **Goal:** _the one sentence definition of done._
`,
  'architecture.md': `# Architecture — {{PROJECT_NAME}}

## Shape (one diagram / bullet tree)
_Top-level components and how data flows between them._

## Tech / stack
- Stack: \`{{STACK}}\`
`,
  'SPEC.md': `# Spec — {{PROJECT_NAME}}

## Behaviors (Given / When / Then — observable, one behavior per ID)
- **S-1** — _When <input/event>, the system <observable outcome>._
- **S-2** — _…_
`,
  'stories.md': `# Stories / Task Graph — {{PROJECT_NAME}}

## Milestone: _v0 — walking skeleton_
- [ ] **T-1 — <title>**
  - Covers: _S-1, S-2 (spec IDs this story implements)_
- [ ] **T-2 — <title>**
`,
}

/** Scaffold a fixture project the way new-project.sh does, then apply overrides. */
function project(name: string, overrides: Record<string, string | null> = {}): string {
  const dir = path.join(root, name)
  fs.mkdirSync(path.join(dir, 'specs'), { recursive: true })
  for (const [file, tpl] of Object.entries(TPL)) {
    const content = overrides[file] === null ? null : overrides[file] ?? tpl
    if (content !== null)
      fs.writeFileSync(
        path.join(dir, 'specs', file),
        content.replaceAll('{{PROJECT_NAME}}', name).replaceAll('{{STACK}}', 'node-ts'),
      )
  }
  return dir
}

const FILLED_PRD = `# PRD — {{PROJECT_NAME}}

## Problem
Terminal sessions die when the laptop sleeps and work is lost.

## Goal / non-goals
- **Goal:** every session survives a reload.
`
const FILLED_ARCH = `# Architecture — {{PROJECT_NAME}}

## Shape (one diagram / bullet tree)
Browser (xterm.js) <-> ws <-> node-pty registry keyed by session id.
`
const REAL_SPEC = `# Spec — {{PROJECT_NAME}}

## Behaviors (Given / When / Then — observable, one behavior per ID)
- **S-1** — When the server starts, it binds loopback only.
- **S-2** — _…_
`
// T-2 is always done; allChecked hinges on T-1 (mixed ticks must NOT be verify)
const REAL_STORIES = (allChecked: boolean) => `# Stories / Task Graph — {{PROJECT_NAME}}

## Milestone 1
- [${allChecked ? 'x' : ' '}] **T-1 — loopback server**
  - Covers: S-1
- [x] **T-2 — spawn whitelist**
  - Covers: S-2
`

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hbui-phase-'))
  templates = path.join(root, 'templates-specs')
  fs.mkdirSync(templates)
  for (const [file, tpl] of Object.entries(TPL)) fs.writeFileSync(path.join(templates, file), tpl)
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const phase = (dir: string) => detectPhase(dir, templates)

describe('S-3: phase detection over fixture trees', () => {
  it('no specs/ → untracked', async () => {
    const dir = path.join(root, 'bare')
    fs.mkdirSync(dir, { recursive: true })
    expect(await phase(dir)).toBe('untracked')
  })

  it('template-identical PRD → idea (name substitution ignored)', async () => {
    expect(await phase(project('fresh'))).toBe('idea')
  })

  it('filled PRD only → design', async () => {
    expect(await phase(project('p-design', { 'PRD.md': FILLED_PRD }))).toBe('design')
  })

  it('filled architecture → spec (template SPEC S-n examples do not count)', async () => {
    expect(await phase(project('p-spec', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH,
    }))).toBe('spec')
  })

  it('≥1 real S-n in SPEC.md → plan (template T-n examples do not count)', async () => {
    expect(await phase(project('p-plan', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
    }))).toBe('plan')
  })

  it('≥1 real T-n in stories.md → execute', async () => {
    expect(await phase(project('p-exec', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': REAL_STORIES(false),
    }))).toBe('execute')
  })

  it('all T-n checked → verify', async () => {
    expect(await phase(project('p-verify', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': REAL_STORIES(true),
    }))).toBe('verify')
  })

  it('missing template dir falls back to placeholder markers (drift tolerance)', async () => {
    const gone = path.join(root, 'no-such-templates')
    expect(await detectPhase(project('drift-fresh'), gone)).toBe('idea')
    expect(await detectPhase(project('drift-design', { 'PRD.md': FILLED_PRD }), gone)).toBe('design')
  })

  it('missing spec files degrade to the earliest phase, not a crash', async () => {
    expect(await phase(project('sparse', {
      'PRD.md': null, 'architecture.md': null, 'SPEC.md': null, 'stories.md': null,
    }))).toBe('idea')
  })

  // —— review findings (judge + standards) pinned as regressions ——

  it('an unchecked T-n without a checkbox blocks verify', async () => {
    expect(await phase(project('p-unboxed', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': '# Stories\n\n- [x] **T-1 — done**\n- **T-2 — no box, not done**\n',
    }))).toBe('execute')
  })

  it('uppercase [X] checkboxes count as checked', async () => {
    expect(await phase(project('p-upper', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': '# Stories\n\n- [X] **T-1 — done**\n- [x] **T-2 — done**\n',
    }))).toBe('verify')
  })

  it('real titles containing <angle-brackets> still count as real IDs', async () => {
    expect(await phase(project('p-angle', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': '# Stories\n\n- [ ] **T-1 — render the <select> dropdown menu**\n',
    }))).toBe('execute')
  })

  it('a regular file named specs is untracked, not a phase', async () => {
    const dir = path.join(root, 'specs-is-a-file')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'specs'), 'not a directory')
    expect(await phase(dir)).toBe('untracked')
  })

  it('a fresh scaffold (stack name substituted into backticks) is idea, not design', async () => {
    // {{STACK}} → `node-ts` is the only diff from the template; must compare equal
    expect(await phase(project('p-stack'))).toBe('idea')
  })

  it('unbolded list-item IDs count (bold is idiom, not a requirement)', async () => {
    expect(await phase(project('p-plain-s', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH,
      'SPEC.md': '# Spec\n\n- S-1 — When the server starts, it binds loopback only.\n',
    }))).toBe('plan')
    expect(await phase(project('p-plain-t', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': '# Stories\n\n- [x] T-1 — loopback server\n',
    }))).toBe('verify')
  })

  it('Covers: lines and prose mentions of IDs are not story entries', async () => {
    expect(await phase(project('p-covers', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': '# Stories\n\nStory IDs are T-n; see S-1.\n- Covers: S-1, S-2\n',
    }))).toBe('plan')
  })

  it('drift fallback: filled content with <-> arrows and `backticks` still reads as filled', async () => {
    const gone = path.join(root, 'no-such-templates')
    expect(await detectPhase(
      project('drift-arch', { 'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH }), gone,
    )).toBe('spec')
  })
})

describe('analyzeSpecs: story progress for the Overview cards (T-7)', () => {
  it('counts real T-n entries and how many are checked', async () => {
    const a = await analyzeSpecs(project('prog-mixed', {
      'PRD.md': FILLED_PRD, 'architecture.md': FILLED_ARCH, 'SPEC.md': REAL_SPEC,
      'stories.md': REAL_STORIES(false),
    }), templates)
    expect(a).toMatchObject({ phase: 'execute', storiesDone: 1, storiesTotal: 2 })
  })

  it('no real stories → null progress (template examples do not count)', async () => {
    const a = await analyzeSpecs(project('prog-none'), templates)
    expect(a).toMatchObject({ phase: 'idea', storiesDone: null, storiesTotal: null })
  })

  it('untracked → null progress', async () => {
    const dir = path.join(root, 'prog-bare')
    fs.mkdirSync(dir, { recursive: true })
    expect(await analyzeSpecs(dir, templates)).toMatchObject({
      phase: 'untracked', storiesDone: null, storiesTotal: null,
    })
  })
})

describe('analyzeArtifacts: per-artifact status for the project homepage (T-8)', () => {
  it('S-4: reports filled/template/missing per artifact plus the real S-n count', async () => {
    expect(await analyzeArtifacts(project('art-mixed', {
      'PRD.md': FILLED_PRD, 'SPEC.md': REAL_SPEC, 'stories.md': null,
    }), templates)).toMatchObject({
      prd: 'filled', architecture: 'template', spec: 'filled', stories: 'missing',
      specCount: 1, nextStory: null,
    })
  })

  it('S-4: a fresh scaffold is all-template with zero counts', async () => {
    expect(await analyzeArtifacts(project('art-fresh'), templates)).toMatchObject({
      prd: 'template', architecture: 'template', spec: 'template', stories: 'template',
      specCount: 0, nextStory: null,
    })
  })

  it('S-4: next story is the first unchecked real T-n, id plus title', async () => {
    const a = await analyzeArtifacts(project('art-next', {
      'stories.md': REAL_STORIES(false),
    }), templates)
    expect(a?.stories).toBe('filled')
    expect(a?.nextStory).toEqual({ id: 'T-1', title: 'loopback server' })
  })

  it('S-4: every story checked → no next story', async () => {
    const a = await analyzeArtifacts(project('art-done', {
      'stories.md': REAL_STORIES(true),
    }), templates)
    expect(a?.nextStory).toBeNull()
  })

  it('S-21: no specs/ directory → null (homepage shows the untracked fallback)', async () => {
    const dir = path.join(root, 'art-bare')
    fs.mkdirSync(dir, { recursive: true })
    expect(await analyzeArtifacts(dir, templates)).toBeNull()
  })
})
