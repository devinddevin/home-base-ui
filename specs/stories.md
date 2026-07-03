# Stories / Task Graph — home-base-ui

> The **Plan** phase output: PRD + SPEC + architecture decomposed into ordered,
> testable stories. This is the working checklist; GitHub Issues/PRs is the durable
> record. One story ≈ one PR. Keep each independently verifiable.
> Story IDs are `T-n` (tasks); spec behavior IDs are `S-n` — don't mix them.

## Milestone 1: walking skeleton
- [x] **T-1 — Repo skeleton, loopback server, projects API, minimal shell** (M) — PR #18
  - Covers: S-1, S-2
  - Verified by: guardrails ci green locally + Actions; `COCKPIT_PORT=5321 npm start`
    lists projects in a browser while the old cockpit still runs on 4321.
  - Depends on: none
  - Notes: add eslint flat config (guardrails lists it; none exists). Port
    `config.ts` / `projects.ts`(+tests) / `api.ts` from old cockpit. Day-one lint
    rule: no fs writes outside future `prefs.ts` (keeps S-52 testable).
- [x] **T-2 — Session registry v1: spawn whitelist, WS attach, first terminal** (M) — PR #19
  - Covers: S-24
  - Verified by: terminal echoes input; non-whitelisted kind → 400, nothing spawned;
    guardrails `failMode` flipped to block and CI rejects a red commit.
  - Depends on: T-1
  - Notes: registry keyed by id (Map, not closure-per-socket); port `commandFor()`
    (kinds `bash|claude|task|scaffold`, cwd jailed to `$HOME`). `specCoverage`
    stays warn until T-14.

## Milestone 2: durable sessions & status
- [x] **T-3 — Durable attach: ring buffer, reattach replay, reconnect backoff** (L) — PR #21
  - Covers: S-6, S-22
  - Verified by: hard-refresh keeps a running `top` with ≥5k lines of scrollback;
    server-side WS kill → client backoff + banner + replay of missed output.
  - Depends on: T-2
  - Notes: RISK #1 — prototype the replay→live seam first (no gap/duplicate;
    chunked xterm write; memory at 10 sessions). Deferred to T-4 (review
    finding on T-3): exited sessions and their buffers are never freed —
    lifecycle policy belongs with the status-lifecycle story.
- [x] **T-4 — Status lifecycle, hook endpoint, scaffold hook wiring** (M) — PR #22
  - Covers: S-9, S-25
  - Verified by: hook curl flips a session to `waiting` on the live event stream;
    input flips it back; unknown-cwd POST → 204 + log, no state change.
  - Depends on: T-3
  - Notes: first-class WS/SSE session-event channel (S-5/S-8 ride on it — no
    polling). Cross-repo: Notification hook into `~/home-base/templates` +
    retrofit helper, port read from `${COCKPIT_PORT:-4321}`.

## Milestone 3: Command Deck
- [x] **T-5 — Shell frame: activity bar, session tree, tabs, status bar, Midnight** (L) — PR #28
  - Covers: S-5
  - Verified by: session exits in-terminal → tree glyph flips without reload;
    frame matches `docs/design/mockups/home-hybrid.html`.
  - Depends on: T-4
  - Notes (review findings, deferred deliberately): the `idle` glyph renders but
    no server transition produces `idle` yet — wire idle detection when a story
    needs it, or at the T-14 spec sweep. Mockup titlebar arrives with T-10's
    window-controls-overlay (fake window chrome in a browser tab is noise).
    Activity-bar icons and status-bar guardrails/janitor fields appear as their
    features land (T-8/T-9/T-13, T-7) — no dead buttons.
- [x] **T-6 — Phase detection engine** (M) — PR #29
  - Covers: S-3
  - Verified by: fixture trees produce all 7 phases per S-3's table;
    `/api/projects` shows sane phases for the real `~/projects` set.
  - Depends on: T-1 (parallelizable with T-3..T-5)
  - Notes: RISK #2 — run heuristic over real projects first; template drift may
    need a placeholder-marker fallback (architecture.md edit, never a SPEC edit).
- [x] **T-7 — Overview screen: phase cards, needs-you strip shell, gh degradation** (M) — PR #30
  - Covers: S-20
  - Verified by: with gh unauthenticated, every card renders with "—" and a
    "GitHub not connected" note; nothing else breaks.
  - Depends on: T-5, T-6
  - Notes (deferred deliberately): mockup shows a 7th post-verify segment
    (optimize) — the S-3 engine has no such phase, segments stay 6. CI chip on
    cards and the "+ New project" card land with their data/flows (T-8, T-12).
- [x] **T-8 — Project homepage: pipeline, chips, next-action, untracked fallback** (M/L) — PR #31
  - Covers: S-4, S-21
  - Verified by: real project's pipeline matches its specs/ state; specs-less repo
    shows "untracked" homepage with working terminals.
  - Depends on: T-6, T-7
  - Notes: endpoint is `GET /api/projects/:name?root=` per the architecture
    boundary (judge: name collision, symlink escape, ready-label window all
    fixed in review). "Ready issues" = ready-for-* triage labels, honest
    newest-open fallback titled "Open issues" (ADR). Deferred deliberately:
    CI chip on Overview *cards* needs a cheap batch signal — lands with T-12's
    task plumbing if at all; homepage CSS still uses literal hexes like the
    rest of the shell — T-13 tokenizes every surface at once.
- [x] **T-9 — Ctrl+K palette with action registry** (M) — PR #32
  - Covers: S-10
  - Verified by: keyboard-only: Ctrl+K → 3 chars → Enter → terminal opens in the
    matched project. Later stories register actions into the registry.
  - Depends on: T-5
  - Notes: S-10's spec-preview / switch-theme / new-project actions are OWED by
    T-12 and T-13 via `contributeActions()` (judge finding, deferred by plan —
    no dead palette entries before their features exist; T-14 sweep verifies
    the full S-10 action list). Palette component tests run under jsdom
    (vitest include now takes .tsx).

## Milestone 4: attention & durability
- [x] **T-10 — Needs-you end-to-end + PWA packaging** (M) — PR #33
  - Covers: S-8, S-17, S-23
  - Verified by: installed PWA badges + notifies ≤5 s after a hook curl; denied
    permission still lights the strip/tree/title with no re-prompt loop.
  - Depends on: T-4, T-7
  - Notes: notifier is injected-deps (NotifyDeps), unit-tested incl. the two
    judge races (edges during a pending permission ask; stale notification
    after a long-open prompt). Reload re-notifies still-waiting sessions —
    deliberate, documented in notify.ts. No service worker: modern Chrome
    installs from manifest alone; add one only if offline support is ever
    asked for. Manifest/index.html restate two theme hexes (JSON can't read
    CSS vars) — T-13 owns keeping them in sync.
- [x] **T-11 — Splits, prefs store, layout persistence, confirm-respawn** (L) — PR #34
  - Covers: S-7, S-11, S-52
  - Verified by: arrange split → restart server → placeholders, zero auto-runs,
    confirm respawns; fs-write spy proves all writes under
    `~/.config/home-base/cockpit/`.
  - Depends on: T-3, T-5
  - Notes: four judge rounds, each real — per-project snapshots + visit-restore
    (ADR: one stage, layouts as snapshots), sanitizeLayout (server accepts any
    JSON object), per-pane actives in the schema, pagehide keepalive flush,
    field-wise descriptor identity, unique prefs tmp per write. stage.ts
    reducer owns tab/pane invariants (standards finding: five handlers each
    re-derived them). Residual, deliberate: per-project snapshots don't store
    their own pane-actives (last restored right tab surfaces); left-edge drop
    doesn't split (right edge or palette only).

## Milestone 5: tools, theming, cutover
- [x] **T-12 — Markdown preview, tasks with exit codes, new-project flow** (L) — PR #35
  - Covers: S-12, S-13, S-16
  - Verified by: edit a spec on disk → preview updates <2 s; run typecheck task →
    exit 0 + duration listed; scaffold a throwaway project end-to-end.
  - Depends on: T-8, T-9
  - Notes: one PR after all (review rounds, not scope, were the bulk). Also
    delivered the T-9-owed palette actions (spec-preview, new-project). Four
    review rounds: NUL-in-source repair, specs realpath jail + quoted npm
    script names (judge), task placeholders respawn via the tasks API with a
    persisted TaskRef (judge — public POST /api/sessions now rejects
    kind:'task'), run-failure surfacing + "✗ killed". Judge pass-3 finding
    (missing express.json) refuted — index.ts:15 has it; chromium e2e proved
    the flow (preview live-update 1.3 s, task ✓ chip, scaffold + Overview
    refresh). **Consciously dropped:** T-8's "CI chip on Overview cards, if
    at all" — task plumbing yielded no cheap batch signal; revisit only if a
    real need shows. pty cwd jail deliberately widened to the workspace roots
    (projects dir may live outside $HOME; S-24-tested).
- [x] **T-13 — Theming: presets, appearance panel, custom migration** (M) — PR #36
  - Covers: S-14, S-15
  - Verified by: Ember restyles entire shell + terminals and survives restart;
    old custom theme file appears unchanged in the list.
  - Depends on: T-5, T-11
  - Notes: themes keep the old cockpit's 14-key + ansi16 shape; theme.ts
    derives ~40 vars (presets pin exact values); shell.css fully tokenized
    with a static midnight :root fallback; xterm re-themes via onThemeChange.
    Review rounds: namespaced theme ids (judge — custom "Midnight" shadowed
    by the preset), prefs-writer race fixed by themeIdRef in every writer,
    --term-bg = terminal.background (off-shade ring), old settings.json
    activeTheme migrated via oldActive. Standards: speculative PUT write
    path deleted (no editor in spec) — /api/themes is GET-only, architecture
    doc corrected; S-52 lint jail caught a direct-fs-write draft. Chromium
    e2e: 8/8 (restyle, live terminal, restart survival, byte-unchanged
    custom). Judge pass 2: no defensible findings.
- [x] **T-14 — Perf verification + cutover** (M) — PR #37
  - Covers: S-50, S-51
  - Verified by: benchmark numbers in PR (<1 s warm load, <50 ms p95 echo @ 10
    sessions); `cockpit.sh` launches this app on 4321; old cockpit deleted;
    spec-coverage 26/26 in block mode.
  - Depends on: T-10..T-13
  - Notes: benchmarks on the real machine — warm load **107–172 ms**, echo
    p95 **2.0 ms** @ 10 sessions. The bench caught a real S-50 blocker:
    /api/projects spent ~700 ms in per-project `gh issue list`; the Overview
    now paints from a git-only `?issues=0` scan and a full scan fills the
    chips. server/perf.test.ts gates S-51 verbatim + the server half of the
    S-50 budget in CI (full browser numbers live in PR #37). Review rounds:
    a claimed-but-failed guardrails edit re-applied for real (ci order
    build-before-test, proven from a distless tree; specCoverage block at
    26/26), pty cleanup + isBinary echo guard. Cross-repo (home-base
    bb4ebd4/22a63c3): cockpit.sh → this app on 4321 (health-verified),
    ADR-0007 amended, hook already port-agnostic (no sweep needed), old
    cockpit deleted with Devin's in-session approval (recoverable from git).

## Milestone 6: v1.1 polish pass (rough draft → final product)
> Scope from the 2026-07-03 expert-panel review (visual, UX, frontend-eng,
> terminal-product) + screenshot critique; Devin approved all six stories and
> mid-run merges. Spec IDs S-60…S-90 carry `(planned: T-n)` markers — each
> story's PR removes the markers it delivers.

- [x] **T-15 — Design-system foundation** (M)
  - Covers: S-60, S-61, S-62
  - Verified by: stylesheet audit test green (token scales only); theme.test.ts
    proves elevation tiers derive for presets + a synthetic custom theme;
    keyboard-vs-mouse focus e2e screenshot.
  - Depends on: none (lands first — every later diff sits on its tokens)
  - Notes: 5-step type scale landed as 10/11/12/13/18 (the planned 15px middle
    step was cut in review — above 13px, hierarchy is carried by weight/color;
    md-preview h2/h3 share --fs-3 and differ by weight), radii 6/10 + pill on a
    calc from `--radius`, 4px spacing grid, surface-0…3 derived in theme.ts,
    one chip component (`data-tone`), three button classes, single
    `:focus-visible`. Sidebar rows lose boxes (transparent + accent bar).
- [x] **T-16 — Motion + overlay discipline** (S/M)
  - Covers: S-63, S-64, S-65
  - Verified by: jsdom tests for single-overlay invariant + focus restore;
    e2e: Escape closes appearance panel (regression for the found bug), typing
    lands in terminal after close; reduced-motion audit.
  - Depends on: T-15
  - Notes: motion tokens (100/160 ms, one ease-out), native `<dialog>` ModalHost
    for palette/appearance (focus trap, backdrop, Escape), entrance fades.
    Fixes: Escape-dead appearance panel, keyboard lost after overlay close.
- [x] **T-17 — Iconography + tab/terminal chrome** (M)
  - Covers: S-66, S-67, S-68, S-69
  - Verified by: e2e with 10 tabs — no clipping, active stays in view,
    middle-click closes, drag reorder persists across reload; close-focus
    lands on neighbor (stage.test.ts); icon audit (no font glyphs).
  - Depends on: T-15
  - Notes: ~10 bundled Lucide-style SVG paths (14px, stroke 1.75,
    currentColor); 36px strip, hover-only ✕ (≥20px hit), fade mask + scroll +
    scrollIntoView; terminal pane padding + accent selection; one scrollbar
    treatment (terminal, sidebar, palette, markdown). Review lines drawn:
    S-69 forbids pictographic glyphs (⌂ ¶ ✕ ▶ ● …) and standalone markers
    render from the icon set (pipeline check, active-theme check) — ✓ ✗ … — · ↑
    embedded in text runs (exit codes, CI chips, counts) are typographic
    marks, not icons (icons.test.tsx enforces the forbidden list); tab
    Delete-key close moves DOM focus with the selection; roving tabindex +
    arrow-key tab navigation deferred to T-19's keyboard model (S-80).
- [x] **T-18 — Session lifecycle + attention** (L)
  - Covers: S-70, S-71, S-72, S-73, S-74, S-75, S-76
  - Verified by: kill e2e (pty gone from registry + tree within 2 s; SIGKILL
    path unit-tested with a SIGHUP-ignoring child); OSC title/cwd unit tests;
    notification tag/coalesce/click tests (NotifyDeps); title-badge e2e.
  - Depends on: T-16, T-17 (context menu rides the overlay host + icons)
  - Notes: `DELETE /api/sessions/:id`; context menu Kill/Restart/Rename/Clear;
    ✕ tooltip "Detach (session keeps running)"; Terminal/Claude Code/Task
    labels (answers the original "just says bash" complaint); activity dot;
    pulsing waiting dot; clickable "needs you" status-bar jump (Alt+J);
    tagged + coalesced + click-through notifications. Review lines drawn:
    S-75's title "marker" is the favicon badge (title carries the count);
    the menu covers exited sessions too (Kill drops, Restart revives);
    Restart reuses the OSC-7-tracked cwd ("tracked cwd" is the live one);
    coalescing dismisses earlier per-session notifications.
- [x] **T-19 — Terminal depth** (L)
  - Covers: S-77, S-78, S-79, S-80, S-81, S-82
  - Verified by: e2e/t19-verify.mjs (search: seed scrollback, count matches,
    navigate, Escape refocus; clipboard copy+paste; jump pill appears and
    snaps; divider drags and the ratio survives reload; Alt bindings fire
    from terminal focus; re-shown pane refits) + unit: linkOpener (Ctrl-click
    gate), termFit (hidden-pane resize policy), termScroll (pill counting),
    keys (Alt model), Palette (binding chips), Appearance (toggle), layout
    (ratio sanitize).
  - Depends on: T-16 (keyboard layer), T-17 (chrome)
  - Notes: @xterm addons search/web-links/webgl (fallback on context loss),
    `minimumContrastRatio: 4.5`, copy-on-select toggle in Appearance,
    draggable split divider ratio → layout prefs, palette shows binding hints.
    OSC 133 shell-integration marks = stretch, not attempted (not spec'd).
    Review lines drawn: the e2e suite now lives in e2e/ (reviews kept flagging
    "Verified by" scripts they couldn't see in the scratchpad — t17/t18
    scripts moved in with it); Alt model is inert while an overlay is open;
    Alt+digit is claimed from terminal apps by design (S-81's contract);
    Ctrl+Shift+C swallows even with no selection (a copy chord should never
    leak into the shell).
- [x] **T-20 — States, errors, first-run** (L)
  - Covers: S-83, S-84, S-85, S-86, S-87, S-88, S-89, S-90
  - Verified by: web/src/toasts.test.ts (push/dismiss/pin/action);
    web/src/exitFooter.test.ts + web/src/closedStack.test.ts (focus-gated
    footer keys, 10-cap stack); web/src/skeleton.test.tsx (grace window);
    web/src/Help.test.tsx (shortcuts + dot legend); web/src/ProjectHome.test.tsx
    (single CTA, labeled sections, single-fire pending, recency);
    e2e/t20-verify.mjs (17 assertions: exit footer Enter/R, Alt+T placeholder
    reopen without auto-run, help overlay, homepage dashboard, task run stays
    home, failure toast + View log — hermetic temp projects root).
  - Depends on: T-16 (toasts/help ride the overlay+motion layer)
  - Notes: bottom-right toast stack (6 s, hover pins); disconnect copy
    "keystrokes paused"; closed-tab stack (10 descriptors, reuses placeholder
    restore); result recency "· 2m ago"; scaffold-done toast "Open homepage →";
    project-home dashboard merge answers the original "what are these tasks?"
    confusion in-place. Review lines drawn: Alt+T reattaches a still-alive
    detached match directly instead of minting a placeholder (respawning
    would double the session); footer R accepts capital R by definition
    (Shift+r IS 'R'), while Ctrl/Alt/Meta chords are ignored; pending task
    rows keep their ORIGINAL startedAt when the session id lands and the
    sweep waits for a real id, so near-instant tasks resolve and View-log
    never opens ''; e2e plumbing lives in e2e/harness.mjs.

## Backlog (not yet scheduled)
- Worktree-per-session with diff review + one-click PR (research favorite; out of
  v1 scope by SPEC).
- Context-aware suggestion banners; Tauri escape-hatch wrapper; mobile companion.

## Notes
- Before marking a story done: guardrails + CI green, spec IDs covered,
  `/code-review` clean (see `~/home-base/workflows/review-loop.md`).
- Checkpoints: pause at milestone boundaries, SPEC changes, and the T-14 deletion.
