// S-4: the homepage CTA offers the phase's next action; S-21: untracked
// projects get a scaffold link instead of a phase action.
import { describe, expect, it } from 'vitest'
import { nextActionFor } from './nextAction.js'

describe('S-4: next-action mapping per detected phase', () => {
  it('S-4: each tracked phase names its forward move and launches Claude', () => {
    expect(nextActionFor('idea', null)).toMatchObject({ label: 'Fill the PRD', kind: 'claude' })
    expect(nextActionFor('design', null).label).toMatch(/architecture/i)
    expect(nextActionFor('spec', null).label).toMatch(/spec/i)
    expect(nextActionFor('plan', null).label).toMatch(/stories/i)
    expect(nextActionFor('verify', null).label).toMatch(/review/i)
  })

  it('S-4: execute resumes the first unchecked story when one is known', () => {
    expect(nextActionFor('execute', 'T-3 — durable attach')).toMatchObject({
      label: 'Resume T-3 — durable attach', kind: 'claude',
    })
    expect(nextActionFor('execute', null).label).toMatch(/continue/i)
  })

  it('S-21: untracked → scaffold link, still a claude launch in the project', () => {
    expect(nextActionFor('untracked', null)).toMatchObject({
      label: 'Scaffold specs/', kind: 'claude',
    })
  })
})
