# Tests of the whole app

These tests use AfterWords as a person does: they click through the real interface, with the real service behind
it. They find what the tests of each part can't, such as a title that is there but can't be read.

Nothing of yours is touched. Every test gets a data folder of its own with invented meetings, keys go into a file in
that folder and not into the computer's password store, and a small stand-in on this PC answers as the summary
service, so nothing costs money or leaves the PC.

## Run them

Once, and again when `service/uv.lock` or a `package-lock.json` changes:

```
cd service && uv sync --frozen --extra audio --extra transcribe --extra openvino --extra claude-api --extra secrets
cd ../ui && npm ci
cd ../e2e && npm ci && npx playwright install chromium
```

After each change of the interface run `npm run build` in `ui/`. Then, in `e2e/`:

```
npm test                       # all of them, about two minutes
npx playwright test meeting    # the files with "meeting" in their name
npx playwright test --headed   # watch it happen
npx playwright show-report out/report
```

CI runs them on every pull request. When one fails, its log shows what was on the page and what the service wrote,
and the pictures are in the run's `e2e-report`.

## What they cover

| File in `tests/click-through/` | What it does |
| --- | --- |
| `setup.spec.ts` | A new install: the first screen, a key for a summary service, a wrong key |
| `meeting.spec.ts` | One meeting: title, notes, names, decisions, summary, transcript, ask, delete and undo |
| `action-items.spec.ts` | Tick, filter, owners |
| `series.spec.ts` | Meeting series and types: rename and delete a series, a summary for the chosen type, what the last meeting left open |
| `side-menu.spec.ts` | Search, tags, width, long lists |
| `summary-faults.spec.ts` | The summary service refuses, stops half-way or is not there |
| `no-network.spec.ts` | The PC loses its network: a meeting opens, a change is saved |
| `backup.spec.ts`, `export.spec.ts` | Back up and restore, export |
| `pages.spec.ts` | Every page, light and dark, wide and narrow: contrast and names for screen readers (WCAG A and AA), nothing wider than the window, no text without room |

Each test also fails when the page or the service writes an error that nobody expected.

## Write one

```ts
import { expect, test } from '../../rig/app.ts'

test('a meeting gets a new title', async ({ app }) => {
  await app.go('/meetings/1')
  await app.page.getByRole('button', { name: 'Rename' }).click()
})
```

- Find things by the words a person reads, or by what a screen reader says. Never by class name.
- `app.api()` prepares or checks something outside the window, `app.summaries` is the stand-in summary service (what
  it was asked, and what it should answer), `app.picks` is what the next folder or file dialog answers, and
  `app.restart()` closes and opens the app.
- `test.use({ start: 'new' })` starts as after a new install, and `'empty'` without meetings. The invented meetings
  are in `rig/seed.py`.
- A test that fails now and then is a fault, in the app or in the test. There are no second tries.

## What still needs a person

Whether a summary is good, how the app feels, and what a real computer adds: its microphone, its graphics, its
tray and its notifications.
