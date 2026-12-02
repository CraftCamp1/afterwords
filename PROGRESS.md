# Progress

Kept current by the orchestrator. The plan is `PLAN.md`.

## Done
- Repo created, plan saved as `PLAN.md`.
- Phase 0 test 1 (transcription speed), English and Norwegian. Numbers in `phase0/RESULTS.md`.
- Phase 0 test 2 tooling: `phase0/compare_summaries.py`; Jamie transcript and summary in `fixtures/private/`.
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

## Not verified
- The Ollama engine against a real Ollama (not installed).
- Recording on real devices (`service/scripts/record_smoke.py` is the manual check), device changes
  such as plugging in a headset, and the worker child process that `serve` starts.

- OpenVINO: the retry on the CPU when the graphics fail during a run, and an interrupted model
  download (both tested with fakes only); a 90-minute track; a real two-track meeting; the load on
  a PC that is in a call.

## Phase 1 "done when"
Not met yet: it needs a real one-hour meeting from recording to stored summary. Phase 2 has not
been started.

## Waiting for you
- Install Ollama and pull two or three models in the 8 to 14 billion parameter range, for the free
  engine and test 2.
- A Norwegian meeting transcript for test 2, and Jamie's template text.
- Run the recorder smoke check with a headset, then a real meeting as the final check of phase 1.
- Open questions from the plan: employer policy, Logseq graph folder, speaker labelling default.

## Known follow-ups
- With no notes, the Claude summary ends with a remark that no notes were included. Adjust the
  template or the message.
- A one-track transcript joins consecutive lines from the same speaker without a length cap, so the
  lines get very long. Cap the joined length.
- NB-Whisper needs an OpenVINO conversion to be fast enough; not tested.
- A packaged desktop build needs another way to start the worker than `python -m`.
- No formatter is enforced (`ruff format` would change 18 files).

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
