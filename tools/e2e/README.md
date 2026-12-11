# tools/e2e: browser smoke tests

Drives the real app in a hidden Chrome (Playwright over CDP). Costs no Claude usage; run it on this PC, not in CI.

```
bun run e2e smoke     # from the repo root
bun run e2e           # every spec in specs/
E2E_APP=prod bun run e2e smoke   # against the production build
```

## How it works
- `run.ts` takes a lock (`.tmp/e2e.lock`), waits while a Vitest run is going, refuses under 6 GB free RAM, starts the app on `127.0.0.1:5297`, starts Chrome, runs each `specs/*.spec.ts` with `bun test` one after another, writes `runs/<time>/report.md`, then stops only the Chrome and server it started.
- **App mode** is one switch near the top of `run.ts` (`APP_MODE`, env `E2E_APP=prod|dev`). `prod` = `vite build` into `.tmp/dist`, served statically (what ships). `dev` = the vite dev server. It defaults to `dev` only while known bug KB-001 (blank production build) is open; the report says PROVISIONAL then.
- Chrome is started by `lib/chrome.ts` (`--headless=new`, debug port on 127.0.0.1, blank profile in `.tmp/profile`); Playwright's own launcher hangs under Bun on Windows, so it only connects (`chromium.connectOverCDP`).
- **No network:** Chrome runs with `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"`, the context aborts any non-127.0.0.1 request (`lib/network.ts`) and blocks service workers. A blocked request fails the check.
- Each spec file gets one fresh browser context (fresh IndexedDB and localStorage); tabs in it share storage, so use the role/layout controls (`setRole`, `setLayout`), not the `openApp` options, after the first tab. `openApp` sets storage keys only when missing, and seeds `Math.random` per tab and load.
- `check(name, fn)` (`lib/app.ts`) fails on a thrown error, any console error, uncaught error or blocked request, and saves a screenshot of every tab. Console errors that are allowed go in `lib/allowed-errors.ts` with a reason.
- `known-bugs.json`: app bugs found while building tests. They are not fixed here. A failing check whose name contains a bug's `check` text shows as KNOWN; one that starts passing is flagged.
- Wait for startup with `waitForStartup(page)` (counts the ~4,000 compendium rows in IndexedDB); never use fixed sleeps.
