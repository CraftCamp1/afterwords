# meetingnotes ui

The interface of the meeting notes app: React, TypeScript (strict) and Vite. It talks only to the
local service in `../service` over its HTTP API. It runs in a browser during development and in the
Tauri webview later.

Needs Node 24 or newer.

```
npm ci
```

## Run against the real service

1. Start the service with a fixed port and token, and allow the dev server's origin. From `../service`
   (PowerShell):

   ```
   $env:MEETINGNOTES_TOKEN = "<at least 16 random characters>"
   uv run --all-extras meetingnotes serve --port 8765 --dev-origin http://127.0.0.1:5173
   ```

   Without `--port` and `MEETINGNOTES_TOKEN` the service picks both itself and prints them as its first
   line (`{"port": ..., "token": ...}`). Set `MEETINGNOTES_DATA_DIR` to a scratch folder to try the
   app without touching your real meetings.

2. Copy `.env.example` to `.env.local` (not committed) and fill in the same port and token:

   ```
   VITE_MEETINGNOTES_URL=http://127.0.0.1:8765
   VITE_MEETINGNOTES_TOKEN=<the token>
   ```

3. `npm run dev` and open http://127.0.0.1:5173. The dev server listens on 127.0.0.1 only, so the
   origin is `http://127.0.0.1:5173`, which is what `--dev-origin` must say.

The token is read in `src/api/connection.ts` only, kept in memory, and dropped from production builds.

## Mock mode

```
npm run dev:mock
```

Runs the app on invented sample data through a mock service worker (MSW), with no service needed.
Changes are kept until the page reloads. Mock mode is for the dev server only: `vite build --mode mock`
stops with an error, so the mocks can never ship. Other data sets: `?scenario=recording` (a recording in
progress) and `?scenario=empty` (a new install), for example
`http://127.0.0.1:5173/?scenario=recording#/meetings/9`.

## Checks

| Script | What it does |
| --- | --- |
| `npm test` | Vitest: the pure modules in `src/lib` and the app against the mocked API (jsdom, time zone fixed to Europe/Oslo) |
| `npm run lint` | ESLint with typescript-eslint (strict, type-checked) and the React hooks rules |
| `npm run typecheck` | `tsc -b`, then `api:check` |
| `npm run build` | Type check and production build into `dist/` |
| `npm run api:types` | Regenerates `src/api/schema.d.ts` from `../service/openapi.json` |
| `npm run api:check` | Fails when `src/api/schema.d.ts` is older than `../service/openapi.json` |
| `npm run screenshots` | Mock-mode screenshots at 1440x900 and 1024x700, light and dark, into `screenshots/` (not committed) |

After the API changes: run `uv run meetingnotes openapi --out openapi.json` in `../service`, then
`npm run api:types` here, and fix what the type check reports.

`npm run screenshots` needs Playwright, which is not a dependency of the app: point `NODE_PATH` at a
folder that has it (`npm root -g` after `npm i -g playwright`). It uses the installed Microsoft Edge;
set `PW_CHANNEL=chromium` to use a browser downloaded by Playwright instead.

## Layout

| Folder | What lives there |
| --- | --- |
| `src/api` | Connection seam (`connection.ts`), typed client (`client.ts`), generated `schema.d.ts`, type aliases, error text, and all TanStack Query hooks (`queries.ts`) |
| `src/lib` | Pure, tested logic: dates and day boundaries, formatting, filters to query, job status and how fresh the state is, autosave state machine and the unsaved-notes store, settings diff, theme |
| `src/components` | Small shared parts: button, dialog, tabs, Markdown view, engine picker, cloud notice, empty and error states |
| `src/features` | The screens: `recording` (top bar, new recording), `sidebar`, `meetings` (list and filters), `meeting` (header, status, tabs, notes), `settings` |
| `src/app` | App shell, providers, hash route, theme hook |
| `src/mocks` | Invented sample data and MSW handlers, used by mock mode and the tests |
| `src/styles` | Design tokens (`tokens.css`), global rules, shared input styles |

## Notes for the Tauri shell

- `getConnection()` in `src/api/connection.ts` is the single place to plug in the port and token the
  shell gets from `meetingnotes serve`.
- The built `index.html` carries a Content Security Policy that only allows connections to
  `127.0.0.1` and the Tauri IPC, and styles from the app's own files only. `connect-src` allows any
  port on `127.0.0.1` because the port is not known at build time: the shell must pin it to the
  service's port in Tauri's own CSP setting.
- Before the window closes, the shell should call `await window.meetingNotes.flushNotes()`. It saves
  notes that are typed but not yet stored and resolves to `true` when the service has all of them
  (`false` means a save failed: keep the window open and let the user see it). The app also saves
  when the page is hidden (`visibilitychange`, `pagehide`) and asks before a reload with unsaved
  notes, but a window close by the shell may not wait for those.
- Links in summaries are shown as text with their address; they never navigate. Opening them in the
  system browser would go through the shell.
