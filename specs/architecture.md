# Architecture — home-base-ui

> Written in the **Design** phase (`domain-modeling`, `codebase-design`) once the PRD
> is trusted. Describes *how*, at a level a fresh session can act on.

## Shape (one diagram / bullet tree)
```
browser (installed PWA, React + xterm.js)
  shell/            ActivityBar · SessionTree · Stage (tabs+splits) · StatusBar · Palette
  screens/          Overview · ProjectHome · TerminalView · MarkdownPreview · Appearance
  theme/            token engine (CSS custom properties, whole-shell)
        ▲ HTTP /api/*        ▲ WS /pty (attach by session id)
server (Express, 127.0.0.1:4321 only)
  projects.ts       scan ~/projects + ~/home-base → git/gh state
  phases.ts         pure fn: specs/ artifacts → phase + per-artifact status
  sessions.ts       PTY registry: spawn (whitelisted kinds), ring buffer, reattach
  hooks.ts          POST /api/hooks/claude ← Claude Code Notification/Stop hooks
  themes.ts         presets + custom themes (migrates old cockpit config)
  tasks.ts          guardrails.json + package.json scripts → runnable tasks
  prefs.ts          the ONLY writes: ~/.config/home-base/cockpit/*.json
```
Data flows one way: disk/git/GitHub → server → UI. UI actions run existing scripts in
PTYs. Nothing round-trips through app-private state.

## Domain model
- **Project** — dir under `~/projects` (+ `~/home-base`). Fields: name, path, git
  (branch, dirty, ahead), issues (nullable), phase. Invariant: derived fresh on scan,
  never stored.
- **Phase** — one of `idea | design | spec | plan | execute | verify | untracked`. Derived: first artifact in [PRD.md filled → design, architecture.md
  filled → spec, SPEC.md has ≥1 `S-n` → plan, stories.md has ≥1 `T-n` → execute,
  all `T-n` checked → verify, no `specs/` dir → untracked]. "Filled" = file differs
  from its scaffold template beyond the substituted project name.
- **Session** — server-side PTY. Fields: id, kind (`bash | claude | task | scaffold`),
  cwd/project, status (`running | waiting | idle | exited`), ring buffer (≥5k lines).
  Invariants: survives WS disconnect; only whitelisted kinds spawn; `waiting` set by
  hook POST or explicit user mark, cleared on next input.
- **Theme** — named token set (colors, accent, terminal palette). Presets: midnight
  (default), daylight, ember. Custom themes user-owned — the old cockpit's
  `themes/*.json` files under configDir, served unchanged (S-15); only the
  *choice* (namespaced theme id) is stored in prefs.
- **Layout** — per-project tab/split arrangement, stored as a pref. Restoring a
  layout after server restart lists dead sessions with confirm-to-respawn — never
  auto-runs commands.

## Key decisions (ADR-lite)
- **Successor, not sibling:** built here; at parity, `~/home-base/bin/cockpit.sh`
  points here and `~/home-base/cockpit/` is deleted. **Why:** deletion parity beats
  two half-UIs. **Rejected:** in-place rewrite (couples redesign to old repo history).
- **ADR-0007 inherited verbatim:** loopback-only, thin wrapper, no second brain.
  **Rejected:** Tauri/Electron (research: PWA + badging + WCO covers app-feel; Tauri
  stays a zero-rework escape hatch pointing at the same URL).
- **Hooks over output-scraping** for waiting detection. **Why:** Claude Code's
  Notification hook is the reliable signal; regexing PTY streams is brittle.
  Fallback heuristic can come later. **Rejected:** ANSI/prompt sniffing as primary.
- **Phase from artifacts, not a status field.** **Why:** no second brain; specs/ is
  already ground truth. **Rejected:** phase stored in prefs or GitHub labels.
- **"Filled" = differs from scaffold template (names normalized); placeholder-marker
  fallback when templates are unreadable** (T-6, RISK #2). Template bodies keep a
  consistent idiom — `_italic_` stubs and `<angle-bracket>` tokens — so template
  S-1/T-1 examples never count as real IDs, and drifted/missing templates degrade
  to marker detection instead of misclassifying. **Rejected:** byte-identical
  compare (scaffolder substitutes `{{PROJECT_NAME}}`/`{{STACK}}`), and counting
  raw `S-n`/`T-n` regex hits (template examples would read as `plan`/`execute`).
  Known residual: the marker fallback (used only when the templates dir is
  unreadable) reads template prose without placeholder markers as filled, so
  a fresh scaffold can skew optimistic (`spec` instead of `idea`) in that
  degraded mode; the primary template-compare path classifies it correctly.
- **Plain xterm panes for agent sessions** (no Warp-style block model). **Why:**
  research found block UIs glitch on streaming agent CLIs; blocks add no value here.
- **Homepage CI signal = GitHub combined-status API** (T-8). **Why:** one cheap
  call keyed off the current branch. Coupling: Actions check runs do NOT populate
  it — our guardrails workflow mirrors its result into a classic commit status;
  repos without such a mirror show `CI —`, which the chip renders honestly.
  **Rejected:** `gh run list` (needs per-repo workflow-name knowledge, slower).
- **Homepage "ready issues" = issues carrying the canonical `ready-for-*` triage
  labels** (T-8, per docs/agents/triage-labels.md), newest first, capped at 5.
  Projects that don't label readiness fall back to the newest open issues and
  the panel is titled "Open issues" so it doesn't promise curation it lacks.
  **Rejected:** always-newest-open (judge: omits the actually-ready issue), and
  a hard label filter (mostly-empty panels for unlabeled projects).
- **One stage, per-project layouts as snapshots** (T-11). The Command Deck is a
  single stage (sessions from many projects coexist beside one Overview), so
  "the arrangement persists per project" (S-4's sibling S-11) is implemented as
  both: the whole stage persists and restores on reload, AND each project's own
  sub-arrangement (its tabs + split membership) is snapshotted under
  `layout.projects[path]` and reopened when that project is next visited —
  dead sessions as confirm-to-respawn placeholders, never auto-run (S-7).
  **Rejected:** per-project workspaces that swap the whole stage on project
  switch (fights the mixed-project session tree and the global needs-you flow).
- **`GET /api/projects/:name` keys the homepage by name, not filesystem path**
  (T-8, per the Boundaries list). Name resolution: `home-base` → the home-base
  root, anything else → a non-hidden direct child of `~/projects`; separators
  and dot-prefixes rejected, so the route cannot read outside the scanned roots.
  **Rejected:** `?path=` + a path jail (second way to spell an existing boundary).

## Tech / stack
- Stack: `node-ts`. Server: express, ws, node-pty (same deps as old cockpit — all
  already audited). Web: react, @xterm/xterm + fit addon, vite. Palette: cmdk-style
  component, no new heavy deps. No CSS framework — tokens + hand CSS (theming is a
  feature, frameworks fight it).

## Boundaries & interfaces
- Stable: `GET /api/projects`, `GET /api/projects/:name` (incl. phase + artifacts),
  `POST /api/sessions` / `WS /pty?id=`, `POST /api/hooks/claude`, `GET/PUT
  /api/prefs` (whole-document; the layout lives under its `layout` key),
  `GET /api/themes` (list-only — the spec has no theme editor, so no write
  endpoint; the old cockpit remains the only writer of custom theme files),
  `GET /api/tasks/:project`, `POST /api/tasks/:name/run`,
  `GET /api/projects/:name/spec/:file` (jailed to the project's real `specs/`).
  JSON shapes versioned in `server/types.ts`.
- Internal: ring buffer format, layout pref schema, phase heuristics.
- File contract: reads projects read-only; writes ONLY under
  `~/.config/home-base/cockpit/`.

## Test strategy
- Unit (vitest, cited `S-n`): phase derivation over fixture `specs/` trees; session
  registry lifecycle (spawn/detach/reattach/buffer); hook → status transitions; theme
  validation + old-config migration; task discovery.
- Integration: supertest over the API; WS attach/replay round-trip on a real PTY.
- UI: component tests for palette filtering + session tree status; visual polish is
  reviewed against `docs/design/mockups/`, not asserted in tests.
- Guardrail green = typecheck + lint + vitest + build (guardrails.json `ci` set).
