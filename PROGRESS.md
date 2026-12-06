# Progress

Kept current by the orchestrator. The plan is `PLAN.md`.

## Done
- Repo created, plan saved as `PLAN.md`.
- Phase 0 test 1 (transcription speed), English and Norwegian. Numbers in `phase0/RESULTS.md`.
- Phase 0 test 2 tooling: `phase0/compare_summaries.py`; reference transcript and summary in `fixtures/private/`.
- Phase 1 code, all tasks in the plan's list, in `service/`: recorder, transcription, merge, summary
  engines (Ollama and Claude), split-and-combine, job queue with resume, audio deletion, command-line
  tool, local API.
- Independent review of phase 1, and its 12 findings fixed.
- End-to-end run with the real speech model and Claude: `meetingnotes import` on the 10-minute
  sample went from audio to a stored summary (transcribe 98.9 s including model load, summarize
  20.2 s). The first try stopped at summarize because Claude Code was not signed in; after the
  sign-in, `retry` resumed at that step.
- OpenVINO transcriber on the integrated graphics, with voice detection in front, as the default
  (faster-whisper stays as the other choice). Reviewed, 9 findings fixed, 497 tests pass, ruff clean.
  Same sample end to end: transcribe 30.5 s, summarize 13.8 s.
- Phase 2, service API for the desktop app (tags, filters, summary versions and redo, speaker
  names, settings, devices, engine status, templates, polled state snapshot, `service/openapi.json`).
  Reviewed, 10 findings fixed, 674 tests pass. Real run: a summary redone through the running
  service on a phase 1 database, by the worker child process.
- Phase 2, interface in `ui/` (React, TypeScript strict, Vite): meeting list with filters and live
  progress, meeting view with Summary, Transcript and My notes, tags, settings, light and dark,
  recording bar. API types are generated from `service/openapi.json`. Reviewed, findings fixed,
  89 tests pass. Real run in a browser against the service: open a finished meeting, write a note
  and read it back, stop and restart the service (state shown as unknown, then recovered).
- Phase 2, desktop shell in `ui/src-tauri/` (Tauri 2): starts the service with its own token inside
  a Windows job object, stops it cleanly on quit, hides to the tray on close, tray menu,
  notifications, log file. Reviewed, 9 findings fixed. Real run in the app window: empty list, a
  tag created, device list, service crash and wrong command screens, single instance, clean quit.
- First real recording through the app (3.5 minutes, microphone and computer audio): recorded
  fine, then hung in language detection on a long stretch of speech. Fixed; the same recording now
  takes 26 s from audio to summary.
- Phase 3, search: FTS5 indexes over transcript lines, the latest summary and notes, kept in step
  by triggers (migration 003); `POST /search` with the list filters; `meetingnotes reindex`; search
  box, results by meeting and a jump to the transcript line in the interface. Reviewed, findings
  fixed, 764 service and 120 interface tests. The migration was tried on a copy of the real database.
- Phase 3, speaker labels: optional labelling of the computer-audio track with pyannote behind a
  `speakers` extra (CPU torch), a per-meeting switch, "add labels afterwards" as its own job,
  remove labels, token in the Windows Credential Manager, models loaded offline after one download
  (migration 004). Reviewed, findings fixed, 929 service and 129 interface tests. Built and tested
  with a stand-in for the models only.
- Restyle of the interface to the approved design: cobalt and orange tokens in light and dark,
  Instrument Sans bundled, one notepad page per meeting (notes, then summary) with the transcript
  in a drawer, the recording pill, day-grouped list, settings on one page that save on change,
  delete with Undo for 6 seconds, Copy as Markdown, narrow layouts down to 720 px. Reviewed,
  findings fixed, 141 interface and 34 shell tests, and a run against the real service on test data
  (notes saved, menus, search, settings, no requests outside this PC). A UI review followed: the
  top bar no longer wraps, menus line up, overlays under 1100 and 820 px behave, arrow keys in the
  list (144 interface tests).
- Phase 4, export: Copy for LLM with a choice of parts, copy summary, save as a Markdown file, send
  to Logseq (page plus one journal line), export of several meetings by tag, dates and space, and a
  CLI `export` command (migration 005). Files go to a folder per space; a file that was edited by
  hand is never overwritten; meeting text cannot create Logseq properties or macros. Reviewed,
  findings fixed, 1083 service and 166 interface tests, and a run against the real service on test
  data with scratch folders.
- Phase 4, compare and combine notes: meetings without a recording (the + in the sidebar), notes from others added by paste or a Markdown or text file, a comparison (in both, only in one, disagreements with the transcript as evidence when there is one) and combined notes written from a "combine" template, editable, with versions (migration 006, job kind compare). Search, export and Copy for LLM include the new texts. Says before the first run when the notes are sent to the cloud engine. Reviewed, findings fixed, 1207 service and 194 interface tests, a real cloud comparison of invented notes through the interface on test data.
- Phase 4, where in the code: repo folders linked per space in Settings, a local index of files, symbols and text (migration 007, git listing with the folder's own git settings unable to run anything, secrets and ignored files skipped, app folders refused), re-index when a job runs (at most 120 s inside a job) or on demand, topics taken from the summary without an engine, and the matches shown under the summary with Copy path. Reviewed, findings fixed, 1320 service and 212 interface tests, and a run through the interface against the real service on test data.
- Comparison view: the comparison is its own view from the top bar (with the number of disagreements), disagreements first and side by side per person with a "Supported" mark and the transcript line, filters by kind and by person, "in both" folded away; the notes page keeps the combined notes and a one-line pointer. "Copy for LLM" is now "Copy". UI review passed, 223 interface tests. Checked on mock data only; the contract did not change.
- Engines: a general engine for any OpenAI-compatible service and a cloud engine with the person's own key (official library, optional extra), next to the sign-in engine and Ollama. Keys are kept in Windows Credential Manager per service address and never returned; a job is tied to the address it was queued for; the interface names where text goes from live data, has an Engines section in Settings and a first-run setup screen (not shown to existing installs) (migration 008). Security review of both parts, findings fixed, 1436 service and 251 interface tests, and a run against a local stand-in service on test data (setup, key, test, address rules, a compare call).
- Progress and voice bars: transcription with OpenVINO now reports progress inside long stretches of speech (before, a stretch without a 2 s pause reported nothing until it was done); each job says whether its progress can be measured, and steps that cannot (summary, compare, merge) show words and a pulsing bar instead of a percent; the shown percent is the overall one, the same as the bar. While recording, the pill shows live levels for the microphone and the PC sound (sent ten times a second on one open request, never stored or logged) and a quiet hint when the microphone gives no sound for 5 s. Reviewed, findings fixed, 1453 service and 264 interface tests; the progress was timed on the public 10-minute sample on the GPU (updates about every 0.5 s, same transcript, same speed).

- Ask: questions about one meeting from its own view in the top bar, answered by the meeting's engine from the transcript, the person's own note and the latest summary, with earlier questions as context and transcript lines cited as time chips (checked against the lines actually sent). A long transcript is cut to the parts the local search finds for the question and the answer is marked as partial. Questions run in the job queue with the address fixed when queued, never change the meeting's status and never hide the meeting's own job; one question at a time per meeting. The cloud notice is shared with compare, and a retry to a host not yet accepted asks first (migration 009, template kind ask). Reviewed, findings fixed, 1497 service and 279 interface tests, and two real questions on invented notes through the sign-in engine on test data (one answerable, one not: it said so).
- Backup: before an upgrade the database is copied (SQLite backup API, checked, newest 5 kept in `backups/` in the data folder) and the upgrade does not run if the copy fails; a database from a newer version is refused with a plain sentence. "Back up now" in Settings and `meetingnotes backup <folder>` copy the database, settings and each meeting's audio to a new folder inside a chosen folder, with a manifest of hashes; `backup --verify` checks a backup, `backup --list` shows the automatic copies. Keys and the service token are never copied. Runs in a background thread with its own status route (jobs need a meeting); the last result is kept in `last-backup.json`. Network shares are allowed as target; the data folder, system folders, the Work and Personal export folders and the Logseq graph are refused. Reviewed (four data-safety findings fixed: extended-length paths past the folder rules, junctions on Python 3.11, pruning the copy just made, bad file names), 1555 service and 292 interface tests, and a run of backup, verify and the refusals on test data.
- Speaker labels without an account: a built-in backend (sherpa-onnx 2.0.3, a plain dependency) is the default for everyone; pyannote stays as the other choice in Settings with its token steps. Two model files (about 33 MB) are fetched once from GitHub releases on the first labelling, with pinned size and SHA-256, only over https to two allowed hosts, a 10 minute limit, checked again each time the engine loads and fetched again if damaged; the interface says so before the first time and shows the download as progress. Reviewed (security review of the download, findings fixed), 1618 service and 295 interface tests, the right speaker count on the four public samples (2, 2, 2 and 4) at about 10 times real time, a full label job on test data, and a real check that the library's own ONNX Runtime and voice detection work together in both load orders. Notices in `THIRD_PARTY.md`.
- Action items: taken from each summary's action items section without an engine (English and Norwegian headings, bullets, numbered lines, tables, items grouped under a person's name), split into task, owner and deadline; a deadline becomes a date only when it is clear, weekdays and "this week" are marked approximate, "next Friday" and slashed dates get none. Stored per meeting (migration 010); a redo keeps ticks by task text, keeps done items that left the summary, never touches hand-made or edited items. An Action items page from the sidebar (overdue, this week, later, no date, done; filters by state and owner; inline edit; link back to the meeting) and a block in the meeting view, where the summary's own section is hidden only when every line became an item. Old meetings are filled in in the background after start. Reviewed, findings fixed, 1736 service and 318 interface tests, and the parser tried by hand on an invented summary.
- Resizable side panes: the meeting list (240 to 480 px) and the transcript drawer (300 to 640 px) are resized by dragging their inner edge or with the keyboard (arrows, Home, End, Enter or double-click to reset); the widths are remembered per person, the middle column always keeps 480 px, and a narrower window clamps the panes without forgetting the saved widths. The top bar's Space and Engine menus are capped when the bar is short. Reviewed (four small bugs fixed), 336 interface tests, and a real mouse drag in a browser on mock data (widths, the pill staying centred, reload, window resizing).
- Comparison choices: each disagreement is a numbered topic with the versions under each other, what the recording says beside them and one separator between topics (no cards). A version or "Keep both" is chosen per disagreement and saved at once; "Accept suggestions" takes the version the recording supports where nothing is chosen yet and never changes a choice already made. "Update combined notes with your choices" asks the engine to write the latest combined notes again as a new version: a chosen version replaces its "(to confirm: ...)" wording, its line under open questions is removed, and nothing else may change. The reply is checked before it is stored (changed blocks, changed characters, dropped headings and bullets) and refused with a plain sentence otherwise; the person's own text, tags and emoji included, is stored unchanged (migration 011, template kind resolve). Against an older service the view is read-only. Reviewed, findings fixed, 1783 service and 345 interface tests, and three real compare and update runs on invented notes through the sign-in engine on test data.
- Own voice detection (installer, step 1): the default transcription path no longer needs faster-whisper, whose install brings PyAV (GPL video codecs in its wheel) and ctranslate2. The Silero voice detection model (1.2 MB, MIT, licence text beside it) ships inside the package and runs with OpenVINO on the CPU; the logic that turns its output into speech stretches is ported to numpy. faster-whisper stays only in the optional `transcribe` extra. Reviewed, 1800 service tests, identical speech stretches to before on the four public samples and on a 16 minute join of them, identical transcripts on three samples, and one transcription run with faster-whisper, PyAV, ctranslate2 and onnxruntime blocked from loading.
- Speech model download (installer, step 2): on a PC without the speech model, the first transcription shows "Downloading the speech model (one time)" with megabytes done out of the total (about 828 MB) in the status line and the meeting list, then transcription counts from 0. First-run setup and the New recording dialog say so beforehand, only while the model is missing. The byte count comes from the download library's own counter, with a plain download and unknown progress as fallback; a meeting with no speech never needs the model; a dropped connection and the offline setting each get their own sentence; finished files are kept on a retry. Reviewed, findings fixed, 1821 service and 355 interface tests, all with stand-ins.
- Old meetings (retention): off by default. Two separate rules in Settings, archive after N days and delete after N days (7 to 3650, delete must be the larger). Archived meetings leave the list and the search unless asked for, and can be brought back; a meeting can be archived or marked Keep by hand. Age counts from the later of the start time and the day the meeting was made, so a back-dated or imported meeting is safe. Never touched: Keep, recording, queued, processing, or any waiting job. Runs in the background two minutes after start and then daily, never during a recording. Before a run deletes, a checked database copy is made (its own name, newest 3 kept); if that fails nothing changes. A run is skipped when the PC clock looks wrong, and when it would delete more than half of the meetings and more than 20, until confirmed. Settings shows live counts, a confirm step and the last run; `meetingnotes retention --preview` and `--run` (migration 012, a run log without titles, a lock file). Reviewed with data safety first, findings fixed, 1891 service and 373 interface tests, and a run on invented meetings on test data (back-dated ones left alone, then deleted after their made-date was moved, with the copy written).
- Code insights: written only when the person presses "Write code insights" under the code matches, never on its own. The engine gets the latest summary, its topics and the strongest code snippets (at most 6 topics, 2 snippets each, 30 lines each) with paths relative to the repo; the transcript and the notes are not sent. Each file is read again when the job runs and refused if it is outside the repo, behind a link, inside the app's own folders, ignored by git now, binary, too large or holds a private key; lines that look like a key, password or token are left out. With a cloud engine a notice and a one-time acceptance per host comes first, separate from the one for meeting text. The answer is stored as versions (migration 013), file paths in it become copy-path links only for files that were sent, and when no match is strong enough there is no button and no engine call. The prompt is editable in Settings with reset. Export and Logseq folders can no longer be put inside a linked repo. Reviewed with what can leave the PC first, findings fixed, 1991 service and 389 interface tests, and a real run on an invented repo and summary through the sign-in engine (three sensible sections, both files linked, the planted token line left out and said so).
- Logseq database graphs (connector, first version, command line only): `meetingnotes export ID --to logseq-db` writes a meeting as one page through Logseq's local API server, with a dry run that only reads. The token is asked for hidden and kept in Windows Credential Manager (`logseq set-token`); the address must be this PC; a chosen graph name (`logseq set-graph`) is checked against the open graph before and after writing, and nothing is written when another graph is open. All of the app's content sits under one block the app owns, and a re-export replaces only that block's children (new blocks first, old ones removed only when Logseq confirms), so blocks the person adds elsewhere on the page are never touched. Page and block ids are stored per meeting and graph (migration 014). Meeting text cannot create pages or tags: links get an invisible character and a "#" before a word gets a backslash, because Logseq's API refuses such a block. Reviewed (token handling, local-only address, safety of the graph), findings fixed, 2106 service tests against a stand-in, and real runs against a test graph: status, the refusal with another graph open, a dry run, creating the page, and three re-exports that replaced the same blocks, with tags, links and a code block in the text.
- Logseq exports: a database graph export also adds one link line on that day's journal; Settings, Export chooses what goes to Logseq (the summary's first section, the full summary, which is the default, or everything). Not checked against a real Logseq: the journal link.
- The engine that signed in with a Claude subscription is removed (the provider's terms no longer allow that sign-in in other products). Database version 16 moves meetings and waiting jobs on it to the own-key engine; what it wrote keeps its name. The own-key engine is the default for a new install.
- Windows installer (`packaging/`): `build.ps1` makes a per-user installer (about 95 MiB) holding the shell and a private Python runtime with the service, so nothing else has to be installed. The speech model is still downloaded on first use. Engines that need extra software are shown as not included. Library usage reporting (OpenVINO, Hugging Face) is switched off at every process start.
- Licence and default model: the code is under Apache-2.0 (`LICENSE`). The own-key engine defaults to Sonnet 5.5; a saved model setting is kept.
- Before sharing: a consent reminder on the first-run screen, `README.md` with install steps and limits, and `PRIVACY.md` on what leaves the PC. Changing the default engine now moves meetings that were on the old default, never from an engine on the PC to one elsewhere.

- Interface round after the first weeks of use: the meeting's parts in tabs, the search field at the top right, the side menu in two parts (Meetings and Action items, then the list), Ask as a chat panel beside the page, and Settings with its own menu, which stands in the side menu's place while Settings is open (beside the sections when the side menu is folded away). Folders are chosen with the Windows folder dialog in the desktop app. The meeting's tags show as pills with a plus button that opens the tag search (at most three, the rest counted).
- Logseq database graphs from the app: "Send to Logseq graph" in the meeting's menu, and the token and the graph are set in Settings, Export, with a status line that says what is missing (Logseq not running, no token, another graph open). The command line is no longer needed for it.
- Automatic stop: a recording can stop by itself when the computer audio has been silent for a set time (off by default, 5 to 120 minutes, only after the call has had sound, never while paused). Windows shows a notification that says why it stopped.
- Speech device: the app lists the devices OpenVINO finds and the first-run setup picks a discrete graphics card, else the integrated one, else the processor; the choice is a list in Settings.

- Import an audio file: "From an audio file" under New meeting takes a WAV, MP3, FLAC or OGG file from this PC (picked with the Windows file dialog or dropped on the open dialog in the desktop app, a typed path in a browser tab), copies it in as one 16 kHz track without touching the original, and queues it like a recording, with the same choice of title, space, engine and speaker labels. M4A and MP4 are refused with a plain sentence, because reading them needs a codec the app does not ship.
- Spaces that can be added, renamed and removed: Work and Personal are now two rows in a spaces table (migration 015, which rebuilds the three tables that only allowed those two names and keeps every row), and Settings has a Spaces part to add a space, rename it, make it the default, give it its own export folder and remove it. Removing asks which space the meetings and linked repos move to; files already exported stay where they are. Every menu, filter, dialog and the batch export read the spaces from the service. A meeting's space is stored as a key that a rename does not change. The upgrade was run on a scratch copy of a real database: every table had the same content before and after.
- A round on first use: "New recording" starts at once with the defaults from the settings (title, space, engine and speaker labels are changed on the meeting), and a new or imported meeting no longer asks for a space. Settings show one section at a time (`#/settings/<section>`), take the whole side menu and have "Back to meetings" at the top; the engines part shows the one engine picked in a list. The side menu has lines between its parts, days that fold, and "Archived" as a row of its own. The sentences that repeated where text is sent are gone from the pages: the first use of a cloud engine still asks, the top bar of a meeting names where its text goes, and Settings say it per engine. Action items can be selected and deleted several at a time, and one speaker can be removed from a meeting (`DELETE /meetings/{id}/speakers/{label}`), which puts that speaker's lines back under "others". The sentence to copy into the meeting chat went with the dialog.

- Second interface round: settings labels stand out from their descriptions and groups have headings; a linked code folder shows its indexing progress (the service reports the share of files gone through); Export settings have one Logseq part with a kind of graph, and choosing a kind clears what the other kind had set; the Ask panel closes on a click beside it; a long speaker list is cut to its start and a count, sorted with the user first; the meeting menu groups "Send to", and "Keep" is "Never archive or delete"; the "Notes from others" tab is "Compare" with the combined notes first, and the "Comparison" tab is "Differences".
- More exports and a new icon: a meeting can be saved as a Word file (written by the service itself, no extra package; opened in Word on this PC and looked right), sent to an Obsidian vault as a note with the date, space and tags as properties (migration 017 lets the exports table take the two new targets), and printed or saved as PDF from the print dialog. Obsidian shows in the meeting menu only when a vault folder is set. A question typed in the Ask view but not sent is kept when the view closes. The app icon is redrawn (sound bars turning into text lines), with its own drawing for small sizes so it stays sharp, and `ui/scripts/icons.mjs` draws every icon file. Not checked: printing in the real window, Obsidian opening a real vault, the icon in the taskbar.
- Quick compare: "Compare notes" in the New meeting menu starts a notes-only meeting at once and opens its Compare tab with the paste form open until two sets of notes are in. No new service code: it is the existing compare without the steps before it.
- Decision log, first step: meetings can belong to a meeting series, and each series has a log of numbered decisions with versions (agreed, changed, dropped; migration 018). A meeting's Decisions tab lists the lines under "Decisions" in its summary and the person confirms each one into the log, with the earlier decision a line seems to change pre-selected by shared words (no engine call, nothing leaves the PC).
- Decision log, views and export: a Decision log page per series, shown as a timeline with the newest meeting first, and export as one Word or Markdown document or through the print dialog. Only what was decided, changed or dropped, the day, the series and optionally the person; nothing from a transcript; a file the app did not write is never overwritten.
- Reading polish: a front page with the latest meetings and open action items, the combined summary read as formatted text with Edit for the Markdown, section headings on one size, a line above Settings in the side menu, and `GUIDE.md` for people who use the app.
- Tidy-up after use: the owner filter lists a person once whatever remark follows the name (new summaries drop the remark), action item rows start at the title's edge with smaller text and boxes, the speakers panel uses icons, the fold button sits beside New meeting, tags fold away, and the Copy popover lost its helper line and the separate Copy summary entry.
- Name and window: the app is called AfterWords in the window, the tray, the dialogs and the installer (the data folder, the export folder and the program file keep their names, so nothing moves). The desktop window has its own top bar with the mark, the name and the window buttons instead of the Windows title bar. The icon has round ends and three text lines at every size, with its own drawing for 24 to 48 px.
- Export contents: file, Word, print and Obsidian exports never hold the transcript unless it is asked for by name, and the meeting menu picks what they hold (executive summary, full summary or combined notes; remembered). A summary alone follows the title without a doubled heading, and the printed page has a title block and spacing for paper. Not checked: the printed page in the real print dialog.
- The local engine turns thinking off, so reasoning models return an answer; run for real against a local 9B model on made-up text, short and split in parts.

## Not verified
- The Ollama engine against a real Ollama (not installed).
- Recording on real devices (`service/scripts/record_smoke.py` is the manual check), device changes
  such as plugging in a headset, also with a Bluetooth headset in hands-free mode.
- Desktop app: tray clicks, the tray icon change, notifications on screen, the quit confirmation
  dialogs, Windows shutdown during processing. The driven runs used a debug build; the release
  build was only checked for starting the service and keeping the debugging port closed.
- Interface against the real service: recording, pause and stop, processing progress, retry, redo,
  delete and rename (tested against mock data only). Screen readers.

- OpenVINO: the retry on the CPU when the graphics fail during a run, and an interrupted model
  download (both tested with fakes only); a 90-minute track; a real two-track meeting; the load on
  a PC that is in a call.
- Restyle: contrast ratios were taken from the design spec, not measured; motion and keyboard use of
  the narrow overlays were not walked through in the desktop window; screen readers.
- Export: Logseq itself reading the pages and the journal line (only the file contents were
  checked), the clipboard inside the desktop window, the default folder in the real Documents.
- Speaker labels with the real pyannote models: never run (no token yet). Speed, accuracy and
  memory on a long meeting are unknown.
- Compare notes: the local engine (Ollama), a meeting with a transcript against the real engine (transcript evidence was only run with mocks and tests), dropping a file with a real drag, and migration 006 on a copy of the real database. An older build crashes on a version 6 database: close the running app before the first start of this build; the way back is the backup.
- Where in the code: match quality on real technical meetings (the one real run was a non-technical sample meeting, where a topic about "phases" matched the plan's phase headings), a large repo, real symbolic links, a folder git refuses to list.
- Engines: no call to a real hosted service was made (the request shape for the own-key cloud engine and real OpenAI-compatible servers is unverified), WebView2 password-save behaviour, the first-run screen in the desktop window.
- Progress and voice bars: the level meters with real devices and in the desktop window (built and tested with stand-ins), a real meeting with a very long stretch of speech, the progress on the NPU. Voice detection and language detection before the first stretch still show 0. An older service without the levels route is asked again every second while recording.

- Ask: a meeting with a real transcript against a real engine (citations and the too-long path were only run with stand-in engines), the local engine, the view in the desktop window. Questions and answers are not in search or export. At 1100 px with the drawer open the top bar already overflowed before this change.
- Backup: the copy before an upgrade on a real older database (tests only), a network share that drops, a second drive, many gigabytes of audio, paths over 260 characters, the error sentences in the desktop window, a restore by the README steps, Python 3.11. Audio without a meeting row is not backed up. No in-app restore yet.
- Built-in speaker labels: a real meeting, Norwegian, crosstalk, any comparison with pyannote (needs the token), a 2 hour track (loaded whole, about 460 MB plus a likely copy), a company proxy, adding labels afterwards on real audio, the downloading state in the desktop window. The voice model's licence (Apache-2.0) is stated by its source, not on the converted file.
- Action items: the shapes real engines write for the section, the page against the real service in a browser, backfill time on a large database. A short group label that is a topic and not a person (for example a team name over items without owners) becomes their owner; redo matching is exact, so a reworded task loses its tick.
- Resizable side panes: touch and pen, the desktop window, a screen reader. With default widths the drawer is 300 px instead of 360 between 1100 and 1159 px wide windows.
- Comparison choices: real notes and a real transcript, the local engine and other engines against the acceptance check (a loosely worded reply is refused and nothing is saved; a short rewrite under about 100 characters could pass), three or more notes with a real engine, the view in the desktop window, a screen reader. An open question worded very differently from its disagreement is not recognised, so removing it makes the update fail. A draft that holds the same tag written two ways keeps the neutral character.
- Own voice detection: a real meeting recording, processors other than this Intel one, a 3 hour track (all frames are built at once, about twice the audio size extra, as before). `scripts/onnxruntime_order_check.py` was edited but not run again. One download test for the speaker models failed once under load and passed on four reruns.
- Speech model download: no real download was run (a dropped connection, the retry, a company proxy, the faster transfer route the library may pick). The size is read from this PC's copy of the pinned model. For a meeting with no speech the list can briefly say "Downloading the speech model"; when the first track has no speech the bar stands still until the download passes the progress already shown. Not seen in the desktop window.
- Old meetings: the real service over days, sleep and wake, a real database, the desktop window, a screen reader. Meetings back-dated before this version count from their start. A clock that ran fast during a finished run keeps later runs skipped until real time passes it. The confirm step is in the interface only; the API takes the setting directly. No screenshot of the "Delete N meetings now" button. At 240 px sidebar width the filter pills are tight.
- Code insights: real repos and real meeting summaries, the local engine, the strength threshold of 0.75 on real code, the desktop window. The secret filter works by pattern and cannot catch everything, so a repo with secrets in its code should not be linked when a cloud engine is used. Hard links out of a repo are not detected. The acceptance step is in the interface; the API takes a request directly. Code insights are not in the export.
- Logseq database graphs: how the page looks in Logseq (headings, the backslash before "#", code lines), a real meeting with a long transcript (hundreds of blocks in one call), a graph switched during an export, another Logseq version, the button and the setup in Settings against a real Logseq (stand-ins only), a busy Logseq (the status line can stay empty for up to 30 s). No tags or properties.

- Interface round: the Windows folder dialog in the real window, the settings menu in the side menu in the desktop window and with a screen reader. Right after folding the side menu in or out, the marked section was only checked in a browser.
- Automatic stop: real audio devices and a real call (tests use stand-ins), the notification on screen. It listens to the computer audio only, so a meeting in the room without a call never stops by itself.
- Speech device: a PC with a discrete graphics card or without any (only this Intel PC was seen). Listing the devices at setup has no time limit.
- Import an audio file: the Windows file dialog and dropping a file in the real window, a real meeting file from start to summary (tests use tones and a stand-in transcriber), a file of several hours (the request waits up to 10 minutes for the copy), a file on a network share. A copy left behind by a crash in the data folder's `import` folder is not cleaned up.
- Installer: never run. Not checked on a clean PC: the SmartScreen warning, first start, the model download, WebView2 missing, uninstall, and installing over an older version (the upgrade hook is compiled but has never run). Not checked on a non-Intel GPU. Whether the ONNX Runtime library inside sherpa-onnx reports anything through Windows event tracing is not known; no network attempt was seen.

## Phase 1 "done when"
Not met yet: it needs a real one-hour meeting from recording to stored summary. Phase 2 was started
before that check, as agreed.

## Waiting for you
- One real meeting of about an hour from recording to stored summary: the final check of phase 1,
  and of the automatic stop.
- Logseq: with the Demo graph open, set the token and the graph in Settings, Export, and send one
  meeting. Nothing is written to another graph until that works.
- Run the installer on a second PC (`packaging/out/installer/`): the SmartScreen warning, first
  start, the speech model download, uninstall.
- Click Choose folder in Settings once (the Windows dialog was never seen on screen).
- Install Ollama and pull two or three models in the 8 to 14 billion parameter range, for the free
  engine and test 2. A Norwegian meeting transcript for test 2.
- Optional, only for the pyannote speaker labels: a free Hugging Face token (steps in
  `service/README.md`). The built-in labels need nothing.
- Open questions from the plan: employer policy, speaker labelling default, which Logseq graph is
  the real target.
- Open choices in the interface: the floating "New recording" pill, "Tasks" or "Action items", a
  People page, Settings as one page or sections, guessed due dates, the app's name and icon, fewer
  cloud notices.

## Known follow-ups
- A database created before the summary template was reworded keeps the old default template
  (it is only written when missing).
- The search text is kept in the interface's address (`#/?q=`); check whether WebView2 stores that
  in its on-disk history, and keep it out if so.
- Meeting ids can be reused after a delete; an import should clear leftover audio in its folder.
- NB-Whisper needs an OpenVINO conversion to be fast enough; not tested.
- The installer is not code signed, so Windows SmartScreen warns on first run.
- A second start of the app shows the window but may not bring it to the front.
- Restyle, needs data the service does not give yet: "from your notes" highlights and timestamp
  chips in the summary, live transcript while recording.
- Search hits are not marked inside the notes editor (a textarea cannot mark text).
- Tag colours are no longer shown; the stored column is unused.
- An app icon is not designed.
- Remembering speakers across meetings (reuse a name for a known voice): needs a stored voice
  fingerprint per person, so decide it with the employer policy question and after speaker labels
  have run for real.
- The date-range filter and "Go to date" stay out; bring a date search back if the list gets long.
- Asked for by the owner, to look at later:
  - M4A and MP4 files for the audio import (the usual format of phone and Teams recordings): needs a
    decoder with a licence that fits.
  - Sort or group the meeting list by tag, with tags visible in the sidebar again.
  - Meeting details as labelled rows under the title (speakers, tags, and later a calendar event).
    Lower priority.
- The desktop shell's default start command uses `--all-extras`, which now also installs the
  speaker label packages (large) on a first start; it should name the extras it needs.
- No formatter is enforced (`ruff format` would change 74 files).
- Compare notes: the add and edit form for notes from others has no autosave (it asks before discarding); the "notes changed" line can stay on until the next refresh after text is typed back; a compare job sets the meeting status to queued, so export waits for it; the queued line says "after the current job" also when nothing else runs.
- Where in the code: Markdown headings match like code symbols, which gives noise for non-technical meetings (weigh them lower or ask for an identifier); repo ids can be reused after a remove; no indexing progress in numbers; focus after Remove relies on render timing.
- Engines: the default model and effort of the own-key cloud engine are the owner's choice (cost); the library waits as long as a rate limit asks; a moved Ollama address is not flagged on retry; the engine hint (a command) is only shown by the CLI.

- Tag pills in a short top bar (transcript open in a window around 1100 px wide) shrink to a few letters; showing fewer pills there needs the count to follow. The plus button is named after the tags for screen readers, while its tooltip says "Change tags".
- A smaller speech model for weak PCs: not built, needs a model choice and measurements.
- An export to a Logseq graph from the command line and from the app at the same time are not kept apart.
- Tests that fail now and then under load, and pass alone: `serviceFailures.test.tsx` (newest text during a meeting switch), `codeInsights.test.tsx` (copy path), `test_diarize_sherpa.py` (two downloads at once).

## Workflow
- `main` holds reviewed work only. Each feature is built on its own branch, gets a review, the full
  test suite and a real run where one is possible, and is merged when that passes.

## Decisions
- Transcription default is OpenVINO on the integrated graphics (checks in `phase0/RESULTS.md`).
  The default model is pinned to one revision (`openvino_model_revision`).
- Folder `meeting-notes`, Python package `meetingnotes`, service in `service/`, managed with uv.
- Speed test audio: first 10 minutes of the public AMI meeting ES2004a with its manual transcript.
  Norwegian: 49 FLEURS nb_no test clips joined to 10 minutes (read speech, not a meeting).
- Workers wrote into the same folder on disjoint files instead of git worktrees, because nothing may
  be committed without approval.
- Recorder library: pyaudiowpatch (has Python 3.13 wheels, updated in 2026).
- faster-whisper 1.2.1 cannot decode files with the current PyAV, so audio is read with soundfile.
- Audio retention is a setting (`audio_retention_hours`, default 24, 0 deletes right after
  transcription).
- Jobs run in a separate worker process, so lowering its priority during a recording does not slow
  the recorder.
- Additions to the plan's data model: `job_step_runs` (time per step), `words` (custom word list),
  `jobs.attempts`, `summaries.job_id`, `meetings.duration_ms`, `meetings.engine`,
  `meetings.label_speakers` and the audio deletion fields.
- Crash recovery: a meeting left in `recording` is repaired and queued at the next start; a job that
  kills the process three times is failed.
