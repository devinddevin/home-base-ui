# home-base-ui

> Scaffolded from home-base. Stack: `node-ts`. This file is the contract for how
> Claude works in this project. Keep it < 200 lines.

## Autonomy: **interactive**
`interactive` = pause for approval at each phase gate (default).
`autonomous` = run to the next checkpoint, then report. Flip this line when trust is earned
for this project. When `autonomous`, still STOP at: schema/data-loss changes, new external
services, anything spending money, or a failing guardrail that can't be auto-fixed.

## Workflow (idea → design → plan → execute → verify → optimize)
Do NOT skip phases. Each has one owner; don't duplicate work across them.

| Phase | Do this | Owner / skill |
|-------|---------|---------------|
| Idea | stress-test the concept; kill it early if weak; fill `specs/PRD.md` | `grilling` |
| Design | domain model + code shape → `specs/architecture.md` | `domain-modeling`, `codebase-design` |
| Spec | fill `specs/SPEC.md` — numbered testable behaviors (`S-n`) | spec template rules |
| Plan | decompose into `specs/stories.md` (`T-n`, each citing the `S-n` it covers) | **Plan mode** |
| Execute | implement test-first; tests cite their `S-n`; one story ≈ one PR | `tdd` |
| Verify | guardrails + CI green, spec IDs covered, adversarial review | hook + CI + `/code-review` + judge |
| Optimize | reuse/simplify pass | `/code-review`, `/simplify` |
| Improve | milestone retro → home-base lessons ledger | `/retro` |

Lite mode (small projects): merge PRD+SPEC into one page, skip architecture.md, go
straight to Plan. Spec IDs and deterministic checks never collapse.
**`specs/SPEC.md` may not change mid-build without explicit human approval.**

## Guardrails (deterministic — hook locally, CI remotely)
`guardrails.json` declares this project's `typecheck` / `lint` / `test` / `build` commands.
- A PostToolUse hook runs the `onEdit` subset after every edit; CI
  (`.github/workflows/guardrails.yml`) runs the `ci` set on every push/PR.
  Once on GitHub, make "guardrails" a **required status check**.
- Start in `failMode: "warn"`; flip to `"block"` once green — drift becomes impossible.
- `node scripts/spec-coverage.mjs` reports spec IDs with no citing test
  (`specCoverage: "warn"` → `"block"` once the walking skeleton exists).

## Review loop (the differentiator)
Before a story is "done": guardrails + CI green, then `/code-review` (high normally,
`ultra` for risky changes), then the cross-lineage judge — `~/home-base/bin/judge.mjs`
(direct OpenRouter, a *different* model family). Skeptic-verify every judge finding
before acting on it. Full loop: `~/home-base/workflows/review-loop.md`.

## Tracking
GitHub Issues/PRs = source of truth. `specs/stories.md` = the working checklist.
No parallel task tracker.

## Agent skills

### Issue tracker
GitHub Issues on this repo via the `gh` CLI (create the repo + push early); external
PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels
Canonical five, default strings. See `docs/agents/triage-labels.md`.

### Domain docs
Single-context: `CONTEXT.md` + `docs/adr/` at the root, created lazily by the skills.
See `docs/agents/domain.md`.

## Conventions
- `/clear` between unrelated tasks. Promote grown procedures to Skills, hard rules to Hooks.
- Native Linux paths only (this project lives outside `/mnt/c` for WSL2 speed).
- Commits: small, one concern each; message says *why*, not just *what*.
