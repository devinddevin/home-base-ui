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
    expect(nextActionFor('execute', { id: 'T-3', title: 'durable attach' })).toMatchObject({
      label: 'Resume T-3 — durable attach', kind: 'claude',
    })
    // a title containing the separator must survive intact (no string re-parse)
    expect(nextActionFor('execute', { id: 'T-9', title: 'palette — registry' }).label)
      .toBe('Resume T-9 — palette — registry')
    expect(nextActionFor('execute', { id: 'T-4', title: '' }).label).toBe('Resume T-4')
    expect(nextActionFor('execute', null).label).toMatch(/continue/i)
  })

  it('S-21: untracked → scaffold link with an honest button, launching Claude', () => {
    expect(nextActionFor('untracked', null)).toMatchObject({
      label: 'Scaffold specs/', button: '▶ Scaffold with Claude', kind: 'claude',
    })
  })
})
