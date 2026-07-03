# Spec — home-base-ui

> The **Spec** phase output and the ground truth for Verify. Numbered, testable
> behavior statements. Every `S-n` must be cited by at least one test (in the test
> name or a comment); `scripts/spec-coverage.mjs` reports the gap. Rules:
> - Never renumber or reuse an ID. Dropped behavior → mark `(dropped: reason)`.
> - **Changing this file mid-build requires explicit human approval** — an agent
>   editing the spec to match its code is the failure mode this file exists to catch.

## Behaviors (Given / When / Then — observable, one behavior per ID)
- **S-1** — When the server starts, it listens on `127.0.0.1` only (port 4321 by
  default, `COCKPIT_PORT` override); it never binds a non-loopback interface.
  <!-- amended 2026-07-02, human-approved: port default made explicit (T-1 review) -->
- **S-2** — When `/api/projects` is requested, every non-hidden directory in
  `~/projects` plus `~/home-base` is returned with name, path, git branch, dirty
  flag, ahead count, open-issue count (nullable), and detected phase; branch and
  ahead are null for directories that are not git repositories.
  <!-- amended 2026-07-02, human-approved: non-hidden + git-field nullability (T-1 review) -->
- **S-3** — Given fixture projects whose `specs/` artifacts are in known states, phase
  detection returns: no `specs/` → `untracked`; template-identical PRD → `idea`;
  filled PRD only → `design`; filled architecture → `spec`; ≥1 `S-n` in SPEC.md →
  `plan`; ≥1 `T-n` in stories.md → `execute`; all `T-n` checked → `verify`.
- **S-4** — When a project is opened, its homepage tab shows the phase pipeline with
  per-artifact status, git/CI chips, a next-action button for the detected phase,
  ready issues (when `gh` works), and recent commits.
- **S-5** — When a session's status changes, its entry in the session tree shows the
  matching glyph (`running | waiting | idle | exited`) without a page reload.
- **S-6** — When the browser reloads while PTY sessions are running, every session
  reattaches automatically with at least the last 5,000 buffered lines replayed.
- **S-7** — When the server restarts with a saved layout, the layout is restored with
  each dead session shown as a confirm-to-respawn placeholder; no command auto-runs.
- **S-8** — When `POST /api/hooks/claude` receives a Notification event whose cwd maps
  to a tracked session, that session becomes `waiting`, the Overview "needs you"
  strip lists it, and (when permission is granted) a Web Notification fires and the
  app icon badge shows the waiting count — all within 5 seconds.
- **S-9** — When the user sends input to a `waiting` session, it returns to `running`
  and the badge count decrements.
- **S-10** — When Ctrl+K opens the palette, typing fuzzy-matches projects, sessions,
  and actions (new terminal in project, launch Claude in project, open spec preview,
  switch theme, new project); Enter executes the highlighted result; the entire flow
  works keyboard-only.
- **S-11** — When a tab is dragged to the stage edge (or split via palette/menu), the
  stage shows two panes side by side; the arrangement persists per project and
  restores on next visit.
- **S-12** — When a `specs/*.md` file is opened in a preview tab, it renders as
  markdown and re-renders within 2 seconds of the file changing on disk.
- **S-13** — When a project is selected, its runnable tasks (guardrails.json commands
  + package.json scripts) are listed; running one opens a task terminal, and after
  exit the list shows that task's last exit code and duration.
- **S-14** — When a theme is selected (midnight default, daylight, ember, or custom),
  every shell surface (chrome, cards, pipeline, terminals) restyles from its tokens;
  the choice persists across restarts.
- **S-15** — Given custom themes saved by the old cockpit in
  `~/.config/home-base/cockpit/`, they appear in the theme list unchanged.
- **S-16** — When "New project" is submitted, `~/home-base/bin/new-project.sh` runs in
  a visible scaffold terminal, and the project appears on the Overview after it exits.
- **S-17** — When the PWA is installed, the manifest supplies name/icons/display so it
  opens as its own window with the custom (window-controls-overlay) titlebar.

## Error & edge behaviors
- **S-20** — When `gh` is missing or unauthenticated, issue counts render as "—",
  ready-issue panels show a plain "GitHub not connected" note, and everything else
  keeps working.
- **S-21** — When a project has no `specs/` directory, its homepage still renders git
  state and terminals; the pipeline area shows "untracked" with a link to scaffold.
- **S-22** — When the PTY WebSocket drops, the client auto-reconnects with backoff and
  replays missed output from the server buffer; the terminal shows a reconnect banner
  while detached.
- **S-23** — When notification permission is denied, waiting sessions still surface in
  the alert strip, session tree, and title — no error, no re-prompt loop.
- **S-24** — When a spawn request names a kind outside the whitelist
  (`bash | claude | task | scaffold`), the API rejects it with 400 and spawns nothing.
- **S-25** — When a hook POST's cwd matches no tracked session, it is accepted (204),
  logged, and changes no session state.

## v1.1 Polish behaviors
<!-- added 2026-07-03, human-approved: Devin approved the six-story polish pass
     (expert-panel scope, T-15…T-20). `(planned: T-n)` = declared, not yet owed
     by tests; the delivering PR removes the marker. -->

### Design system (T-15)
- **S-60** — Every font size, corner radius, and padding/gap in the shell
  stylesheet draws from the declared token scale (5 font-size steps, 3 radii +
  pill, 4px spacing grid); a stylesheet audit test fails on literals outside the
  scale. (planned: T-15)
- **S-61** — For any valid theme, the derived variables include three distinct
  surface-elevation tiers (chrome / cards / overlays) — themes inherit elevation
  without declaring it. (planned: T-15)
- **S-62** — Keyboard focus paints the shared `:focus-visible` outline on every
  interactive element; mouse clicks do not. (planned: T-15)

### Motion & overlays (T-16)
- **S-63** — At most one overlay (palette, appearance, help, context menu) is
  open at a time; opening another closes the first. (planned: T-16)
- **S-64** — Escape and backdrop click close the open overlay, and keyboard
  focus returns to the element focused before it opened — a terminal keeps
  receiving keystrokes. (planned: T-16)
- **S-65** — All motion uses the shared duration/easing tokens and is disabled
  under `prefers-reduced-motion`. (planned: T-16)

### Tab & chrome mechanics (T-17)
- **S-66** — When tabs exceed the strip width, the strip scrolls (never clips),
  keeps the active tab in view, and fades the overflow edge. (planned: T-17)
- **S-67** — Middle-click closes a tab; dragging within the strip reorders tabs
  and the order persists in the saved layout. (planned: T-17)
- **S-68** — Closing the focused tab focuses its left neighbor in the same pane;
  Overview gains focus only when the pane empties. (planned: T-17)
- **S-69** — Chrome glyphs render from the bundled inline-SVG icon set with
  accessible names; no font-character icons remain. (planned: T-17)

### Session lifecycle & attention (T-18)
- **S-70** — `DELETE /api/sessions/:id` sends SIGHUP (SIGKILL after 3 s if still
  alive), removes the session from the registry and listings, and notifies
  attached clients; unknown id → 404. (planned: T-18)
- **S-71** — Session tabs and tree rows offer Kill, Restart (same kind/cwd),
  Rename, and Clear buffer; the tab ✕ is labeled as detach ("session keeps
  running"). (planned: T-18)
- **S-72** — Session labels use product names (Terminal, Claude Code, Task) —
  never raw spawn kinds; a manual rename wins for that session's lifetime.
  (planned: T-18)
- **S-73** — An OSC 0/2 title set by the running program becomes the tab/tree
  label (unless renamed); OSC 7 updates the session's tracked cwd.
  (planned: T-18)
- **S-74** — A non-visible session that produces output shows an activity
  indicator distinct from its status glyph until viewed. (planned: T-18)
- **S-75** — While any session waits, `document.title` carries the waiting count
  and marker; the status-bar waiting control is clickable and cycles focus
  through waiting sessions. (planned: T-18)
- **S-76** — Web notifications are tagged per session (no duplicates across
  reloads), coalesce when several sessions wait, and clicking one focuses the
  app on that session. (planned: T-18)

### Terminal depth (T-19)
- **S-77** — Ctrl+Shift+F opens find-in-terminal for the focused pane with match
  count and Enter/Shift+Enter navigation; Escape closes it and refocuses the
  terminal. (planned: T-19)
- **S-78** — URLs in terminal output are Ctrl+clickable; Ctrl+Shift+C copies the
  selection, Ctrl+Shift+V pastes; copy-on-select is a persisted Appearance
  toggle. (planned: T-19)
- **S-79** — When scrolled up and new output arrives, a jump-to-bottom
  affordance with the new-line count appears; clicking it or typing snaps to the
  bottom. (planned: T-19)
- **S-80** — The split divider drags to resize; the ratio persists in the saved
  layout and restores. (planned: T-19)
- **S-81** — Alt+1…9 / Alt+←→ / Alt+W / Alt+0 (tab N / prev-next / close /
  Overview) work while a terminal is focused; palette rows show the binding for
  actions that have one. (planned: T-19)
- **S-82** — A hidden pane never sends a resize to its pty; on re-show the
  terminal refits to correct cols/rows. (planned: T-19)

### States, errors, first-run (T-20)
- **S-83** — Spawn, respawn, scaffold, and task-run failures surface as
  dismissible toasts (auto-dismiss, hover pins, Retry where retryable); the
  tree's error slot shows only scan errors. (planned: T-20)
- **S-84** — A disconnected terminal states that keystrokes are paused while
  reconnecting; an exited session shows a footer with its exit code and
  Enter-to-close / R-to-rerun, handled only while that pane is focused.
  (planned: T-20)
- **S-85** — A reopen-closed-tab action (shortcut + palette) restores the most
  recently closed tab from a stack of the last 10 via the placeholder restore
  path. (planned: T-20)
- **S-86** — Running a task keeps focus on the homepage; only that task's row
  shows a pending state; results show age alongside exit code/duration; failures
  toast with a View-log action opening the task session. (planned: T-20)
- **S-87** — Buttons that spawn (Respawn, Scaffold, task ▶) are single-fire:
  disabled while their request is pending. (planned: T-20)
- **S-88** — A help overlay (`?` button / Ctrl+/) lists keyboard shortcuts and
  the status-dot legend. (planned: T-20)
- **S-89** — Regions still loading after ~150 ms show geometry-matched skeletons
  rather than text placeholders; nothing flashes for faster loads.
  (planned: T-20)
- **S-90** — The project homepage presents one merged untracked/next-action
  call-to-action (never duplicated), and the Tasks panel labels its sources
  ("Guardrails checks" / "npm scripts") with the npm section collapsed by
  default. (planned: T-20)

## Non-behavioral requirements (measurable)
- **S-50** — With the server warm, loading the app to an interactive Overview takes
  < 1 s on the target machine.
- **S-51** — Terminal keystroke echo stays under 50 ms p95 locally with 10 concurrent
  sessions.
- **S-52** — The server's only filesystem writes are under
  `~/.config/home-base/cockpit/` (verified by test spying on fs writes).

## Out of scope (no IDs — these are promises *not* made)
- Worktree-per-session management, diff review, PR creation UI.
- Any non-loopback binding, auth layer, or remote/mobile access.
- Tauri/Electron wrapper (documented escape hatch only).
- Task/issue tracking beyond reading GitHub — Issues remain the only tracker.
- Block-model terminal (Warp-style); agent panes stay plain xterm.
