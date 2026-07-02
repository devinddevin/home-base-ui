import type { Phase, SpawnKind, StoryRef } from './api.js'

export interface NextAction { label: string; button: string; kind: SpawnKind }

const CONTINUE = '▶ Continue with Claude'

/** S-4: the homepage CTA names the phase's forward move; S-21: untracked
 * projects get the scaffold link. Every action launches Claude in the
 * project — the `scaffold` spawn kind runs new-project.sh, which refuses
 * existing directories, so it cannot serve a project that already exists. */
export function nextActionFor(phase: Phase, nextStory: StoryRef | null): NextAction {
  switch (phase) {
    case 'idea': return { label: 'Fill the PRD', button: CONTINUE, kind: 'claude' }
    case 'design': return { label: 'Design the architecture', button: CONTINUE, kind: 'claude' }
    case 'spec': return { label: 'Write SPEC behaviors', button: CONTINUE, kind: 'claude' }
    case 'plan': return { label: 'Break the spec into stories', button: CONTINUE, kind: 'claude' }
    case 'execute':
      return {
        label: nextStory
          ? `Resume ${nextStory.title ? `${nextStory.id} — ${nextStory.title}` : nextStory.id}`
          : 'Continue the build',
        button: CONTINUE,
        kind: 'claude',
      }
    case 'verify': return { label: 'Run the review loop', button: CONTINUE, kind: 'claude' }
    case 'untracked':
      return { label: 'Scaffold specs/', button: '▶ Scaffold with Claude', kind: 'claude' }
  }
}
