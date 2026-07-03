# e2e — Chromium verification per story

Real-browser checks for behavior vitest can't reach (xterm rendering, drag,
clipboard, window focus). One script per story, each self-contained:

- boots the server on its own port with an **isolated `COCKPIT_CONFIG_DIR`**
  (never touches your real prefs),
- drives headless Chromium via playwright,
- prints `PASS`/`FAIL` per assertion and `RESULT: ALL PASS` on success
  (non-zero exit otherwise).

```sh
npx playwright install chromium   # once
npm run e2e                       # all stories
node e2e/t20-verify.mjs           # one story
```

Not part of `guardrails.ci` (needs a browser download); run before merging
anything that touches the terminal, tabs, or session lifecycle.
