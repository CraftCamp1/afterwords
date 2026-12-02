# meetingnotes service

The local service of the meeting notes app. It records a meeting as two audio tracks (your microphone
and the computer audio), transcribes them on this PC with OpenVINO (or faster-whisper), merges them into one
transcript and writes a summary with the chosen engine (Ollama on this PC, or Claude through Claude
Code). Everything is stored in one SQLite file. A command-line tool drives it today; the desktop app
will use the small HTTP API that `meetingnotes serve` starts.

## Install

Needs Python 3.11 or newer and [uv](https://docs.astral.sh/uv/). From this folder:

```
uv sync --all-extras
```

The extras are `audio` (recording, Windows only), `openvino` (the default transcriber),
`transcribe` (faster-whisper, the other transcriber), `claude` (the Claude engine) and `secrets`
(Windows Credential Manager). Without them the rest still installs and the tests run. Only the
transcriber you choose needs its extra, for example `uv sync --extra audio --extra openvino`.

## Transcription

Two transcribers, chosen with the `transcriber` setting:

- `openvino` (default): Whisper large-v3-turbo through OpenVINO, on the integrated graphics of the
  processor (device `GPU`). No separate graphics card is needed; "GPU" is OpenVINO's name for the
  graphics built into Intel Core Ultra and similar processors. If the model cannot be loaded on
  that device, the CPU is used instead and the log says so. If the device fails during a run (a
  driver reset, out of memory), that part is done again on the CPU and the next track tries the
  device again. Voice
  detection (Silero, from faster-whisper, no torch) finds the speech first and only speech goes to
  the model, so silent stretches give no invented text. The first load compiles the model for the
  device; the compiled model is cached in `openvino-cache` in the data folder, which makes later
  starts faster.
- `faster-whisper`: Whisper on the CPU. Slower, and the `whisper_*` settings apply to it only.

If the chosen transcriber's extra is not installed, or `transcriber` has an unknown value, the
meeting fails at the transcribe step with a message that says what to install or which values are
valid; `retry` runs it again. Other commands keep working.

Both download their model from Hugging Face on first use, detect the language when the meeting has
none, and use the custom word list (`meetingnotes words`) to help with names and terms. Keep that
list short: it shares the model's 448-token window with the text. faster-whisper keeps the first
500 characters; OpenVINO keeps the first 150 tokens: about 75 ordinary English words, 40 to 50
product names or acronyms, 25 Norwegian compound words or ids. With OpenVINO, a word list can make the model repeat a
listed word in a loop; such a part is transcribed again without the list, and a list the model
refuses is left out for the rest of that track. Both are logged.

## Commands

Run each with `uv run meetingnotes ...`; `meetingnotes COMMAND -h` shows all options.

| Command | What it does | Example |
| --- | --- | --- |
| `record` | Records until you press Enter (`p` + Enter pauses and resumes), then transcribes and summarizes, and prints the time per step. Ctrl+C stops and keeps the audio. One recording runs at a time on this PC. | `meetingnotes record --title "Weekly sync" --space work` |
| `import` | Adds existing 16 kHz mono WAV files as a meeting: one file is microphone only, two are microphone and computer audio, `--system-only` treats one file as computer audio. | `meetingnotes import mic.wav system.wav --engine ollama` |
| `list` | Meetings, newest first: id, date, space, status, length, title. | `meetingnotes list --space work` |
| `show` | The latest summary; `--transcript` and `--timings` add the transcript and the time per step. | `meetingnotes show 12 --timings` |
| `worker` | Processes queued meetings until Ctrl+C, at lower priority while a recording runs. `--once` stops when the queue is empty. | `meetingnotes worker` |
| `retry` | Runs a failed meeting again from the step that failed. | `meetingnotes retry 12` |
| `devices` | Names of the microphones and outputs, for the settings file. | `meetingnotes devices` |
| `words` | Shows or replaces the custom word list that helps transcription with names and terms. | `meetingnotes words --set "Kubernetes,Grafana"` |
| `settings` | Prints the settings file path and values; creates the file with defaults if missing. | `meetingnotes settings` |
| `serve` | Starts the local API (below) and a worker process for the queue. | `meetingnotes serve --port 8765` |

`record`, `import` and `retry` process the meeting right away unless you add `--no-process`; then a
running `meetingnotes worker` (or the API) picks it up. Only one process runs jobs at a time.

Every command that opens the database first deletes audio whose retention time is up. `record`,
`import`, `worker` and `serve` also finish meetings left in status `recording` by a process that was
killed: they repair the WAV headers, store the length and queue the meeting, or mark it `failed`
when no usable audio is left. A meeting another process is still recording is left alone.

A job that was running when its process died is resumed at its step. After 3 attempts at the same
job it is marked `failed` instead, so one meeting cannot block the queue; `retry` starts the count
again. Stopping the worker with Ctrl+C does not count as an attempt.

To convert another audio file for `import`: `ffmpeg -i input.m4a -ar 16000 -ac 1 output.wav`.

## Local API

`meetingnotes serve` listens on 127.0.0.1 only. Its first line on stdout is JSON with the port and
the access token, for the program that started it:

```
{"port": 51234, "token": "..."}
```

Every request needs `Authorization: Bearer <token>`. The token comes from the `MEETINGNOTES_TOKEN`
environment variable (at least 16 characters), or a new random one is made at each start. Without
`--port` a free port is chosen.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Service and worker state |
| `GET /meetings?space=work` | Meetings, newest first |
| `GET /meetings/{id}` | Meeting, latest summary, note, job state and progress, time per step |
| `GET /meetings/{id}/transcript` | Segments and the formatted transcript |
| `PUT /meetings/{id}/note` | Save your note: `{"body_markdown": "..."}` |
| `POST /meetings/{id}/retry` | Re-queue a failed meeting |
| `POST /recording/start` | Start recording: `{"title": ..., "space": ..., "engine": ...}`, all optional |
| `POST /recording/pause`, `/resume`, `/stop` | Control the running recording |
| `GET /recording/status` | State, elapsed time and which sources are active |

One recording runs at a time on this PC (409 otherwise, also when `meetingnotes record` is running).

The API runs the queue in a child process (`meetingnotes worker --supervised`, same data folder, no
access token), so the lower priority it takes while a recording runs never slows the recorder. It is
started and stopped with the API, restarted with a growing pause if it dies (at most 5 times in a
row), and stops by itself when the API's process is gone. `GET /health` shows whether it runs.

## Where data lives

Everything is in one folder: the database `meetingnotes.db`, `settings.json`, audio under
`audio/<meeting id>/` until it is deleted after transcription, and the lock files `worker.lock` and
`recorder.lock` that keep two processes from running jobs or recording at once. By default the
folder is the user's app data folder (`%LOCALAPPDATA%\MeetingNotes` on Windows; `meetingnotes
settings` prints it). The folder also holds `openvino-cache`, compiled speech models that can be
deleted at any time. To use another folder, or to move your data, stop the service, move the folder
and set `MEETINGNOTES_DATA_DIR` to the new path.

## Settings file

`settings.json` in the data folder. Missing fields use the default.

| Field | Default | Meaning |
| --- | --- | --- |
| `default_space` | `personal` | `work` or `personal` for new meetings |
| `default_engine` | `claude` | `claude` or `ollama` |
| `label_speakers_default` | `false` | Speaker labels for new meetings (arrives in a later phase) |
| `audio_retention_hours` | `24` | Hours to keep audio after transcription; `0` deletes it at once |
| `default_language` | `en` | Meeting language when there is no speech to detect it from |
| `transcriber` | `openvino` | `openvino` or `faster-whisper` (see Transcription) |
| `openvino_model` | `OpenVINO/whisper-large-v3-turbo-int8-ov` | Hugging Face repo id (`owner/name`) or a local folder with an OpenVINO Whisper model |
| `openvino_model_revision` | a fixed commit | Commit of the Hugging Face model; empty takes the latest. Change it together with `openvino_model` |
| `openvino_device` | `GPU` | OpenVINO device: `GPU` (integrated graphics), `CPU` or `NPU` (the AI chip; its first load takes minutes) |
| `whisper_model` | `large-v3-turbo` | faster-whisper speech model |
| `whisper_detect_model` | empty | Model for language detection; empty uses `whisper_model`. Set it to a multilingual model when `whisper_model` is English-only (such as `distil-large-v3`) |
| `whisper_models_by_language` | `{}` | Another model per language, keyed by the detected language code, for example `{"no": "<model name>"}`. Norwegian is always `no` (`nb` and `nn` count as `no`) |
| `whisper_compute_type` | `int8` | faster-whisper compute type |
| `whisper_batch_size` | `8` | Batched transcription; `1` turns batching off |
| `ollama_url` | `http://127.0.0.1:11434` | Must be on this PC |
| `ollama_model` | empty | Ollama model name; needed for the `ollama` engine |
| `ollama_num_ctx` | `8192` | Ollama context size |
| `ollama_timeout_s` | `900` | Seconds before an Ollama call gives up |
| `claude_model` | empty | Claude model; empty uses the Claude Code default |
| `mic_device` | empty | Microphone name from `meetingnotes devices`; empty is the Windows default |
| `system_device` | empty | Output to capture; empty is the Windows default |

## Tests

```
uv run pytest -q
uv run ruff check src tests
```

The tests use fakes for audio devices, transcription and summary engines: they record nothing, call
no service and download no model.

## Known limits

- A headset is the supported setup. With speakers, the microphone also picks up the other people,
  so their words can appear twice.
- Recording needs Windows (WASAPI).
- The Ollama engine needs Ollama installed and the model pulled. The Claude engine needs Claude Code
  installed and signed in on this PC.
- The first transcription downloads the speech model (1 to 3 GB) from Hugging Face.
- If the service is killed while recording, that meeting stays in status `recording` until the
  next `record`, `import`, `worker` or `serve` finishes it (see Commands). Audio not yet written to
  disk when the process died is lost.
- Nothing about transcripts, notes or summaries is written to the logs; they hold ids, counts and
  durations only.
- OpenVINO's usage statistics come from its model conversion tools, which the app does not use; the
  speech runtime has none, and the app sets `OPENVINO_TELEMETRY_OPTOUT=1` anyway.
