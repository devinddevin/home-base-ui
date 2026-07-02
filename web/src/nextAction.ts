import type { Phase, SpawnKind } from './api.js'

export interface NextAction { label: string; kind: SpawnKind }

/** S-4: the homepage CTA names the phase's forward move; S-21: untracked
 * projects get the scaffold link. Every action launches Claude in the
 * project — the workflow's next step is always a conversation. */
export function nextActionFor(phase: Phase, nextStory: string | null): NextAction {
  switch (phase) {
    case 'idea': return { label: 'Fill the PRD', kind: 'claude' }
    case 'design': return { label: 'Design the architecture', kind: 'claude' }
    case 'spec': return { label: 'Write SPEC behaviors', kind: 'claude' }
    case 'plan': return { label: 'Break the spec into stories', kind: 'claude' }
    case 'execute':
      return { label: nextStory ? `Resume ${nextStory}` : 'Continue the build', kind: 'claude' }
    case 'verify': return { label: 'Run the review loop', kind: 'claude' }
    case 'untracked': return { label: 'Scaffold specs/', kind: 'claude' }
  }
}
