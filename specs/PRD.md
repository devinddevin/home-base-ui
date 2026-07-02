# PRD — home-base-ui

> Product Requirements. Written in the **Idea/Spec** phase, before any code.
> Keep it short and decisive. Grill it (`grilling`) before you trust it.

## Problem
The current cockpit (`~/home-base/cockpit`) works but reads as a webpage, not a tool:
a flat project list, ephemeral terminal tabs that die on refresh, no sense of where any
project stands in the idea→verify arc, and no signal when a Claude session is sitting
blocked waiting for input. The workflow lives in CLAUDE.md, not in the UI — every
session starts with manual re-orientation. Single user (Devin), WSL2, every day.

## Goal / non-goals
- **Goal:** A single hub that shows the true state of every project at a glance,
  makes "what needs me right now" impossible to miss, and hosts all day-to-day work
  (Claude sessions, terminals, specs, issues) in one polished app-grade shell.
- **Non-goals:** Multi-user or remote access; a task tracker (GitHub Issues stays the
  only tracker — ADR-0002); a native binary (installed PWA covers app-feel; Tauri is a
  later escape hatch); replacing any `bin/` script with UI-only logic (ADR-0007's
  thin-wrapper rule is inherited wholesale).

## Users & core scenarios
1. As the operator, I open Home Base and see every project's phase, git/CI state, and
   live sessions, so I know what to do next without reconstructing context.
2. As the operator, I get a notification + app badge when a Claude session needs input,
   so sessions run in the background instead of being babysat.
3. As the operator, I click a project and land on its homepage — phase pipeline,
   next action, ready issues — and one button resumes work with Claude.
4. As the operator, I reload the browser (or restart the server) and my terminals and
   layout come back, so the hub is durable enough to live in.
5. As the operator, I hit Ctrl+K and jump to any project, session, or action by typing
   a few characters.

## Requirements
- **Must:** Command Deck shell (activity bar · session tree · tabbed stage · status
  bar); Overview tab with per-project phase cards + "needs you" strip; project
  homepage with phase pipeline derived from `specs/` artifacts; persistent PTY
  sessions; waiting-on-you detection via Claude Code hooks; Ctrl+K palette; Midnight /
  Daylight / Ember theme presets driving the whole shell; installed-PWA polish
  (custom titlebar, icon badge).
- **Should:** Markdown preview of spec files; scripts-as-tasks with last exit code;
  two-pane splits; migration of existing custom themes.
- **Won't (yet):** Worktree-per-session with diff review; context-aware suggestion
  banners; Tauri wrapper; any non-loopback binding; mobile companion.

## Success criteria (measurable)
- Opening the app answers "what needs me?" in one glance: waiting sessions surface in
  the alert strip, rail, and app badge within 5 s of the hook firing.
- Browser refresh loses zero running terminals; server restart offers confirm-respawn.
- Any project/session/action reachable via palette with keyboard only.
- Old cockpit deleted at cutover with no lost capability (deletion parity, ADR-0006).

## Risks / open questions
- Phase detection is heuristic (template-diff based) — must degrade to "untracked"
  gracefully, never block usage on a wrong guess.
- Claude Code hook wiring must be added to project scaffolds; sessions started outside
  the hub won't report waiting state (accepted for v1).
- Scope creep into a tracker/second brain — SPEC's out-of-scope list is the fence.
