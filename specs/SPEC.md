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
