# Phase 0: measurements

Two tests that pick the defaults for the app (see "Phase 0" in `../PLAN.md`):

1. **Transcription speed and accuracy.** Each speech-to-text setup transcribes the same 10 minutes
   of audio on this PC. The script records load time, run time, speed (audio seconds per second of
   work) and word error rate against a reference transcript. English uses a real meeting recording;
   Norwegian uses read speech, not a meeting.
2. **Summary quality.** One transcript is summarized by several engines (local Ollama models and
   Claude) with the same template, so the results can be compared side by side.

Downloaded audio, model output and private meeting material stay out of git: `data/`, `out/` and
`*.log` here, and `fixtures/private/` at the repo root, are ignored.

## Setup

Needs [uv](https://docs.astral.sh/uv/) and, on Windows, Git Bash for the `.sh` scripts. From this
folder:

```
uv sync
```

The speech models are downloaded from Hugging Face on first use (1 to 3 GB each).

## Test 1: transcription speed

### Input files

Put these in `phase0/data/`:

| File | What it is | Where it comes from |
| --- | --- | --- |
| `ES2004a.Mix-Headset.wav` | AMI meeting ES2004a, all headsets mixed, 16 kHz mono | AMI Meeting Corpus, <https://groups.inf.ed.ac.uk/ami/download/>: choose meeting ES2004a and the "Headset mix" audio |
| `ami_public_manual_1.6.2.zip` | AMI manual annotations, version 1.6.2; only the word files `words/ES2004a.*.words.xml` are used | Same site, "AMI manual annotations v1.6.2" |
| `fleurs_nb/test.tsv` | FLEURS Norwegian (`nb_no`) test split: file name and transcript per clip | Hugging Face dataset `google/fleurs`, file `data/nb_no/test.tsv` |
| `fleurs_nb/test/*.wav` | The test clips, 16 kHz | Same dataset, `data/nb_no/audio/test.tar.gz`, unpacked into `data/fleurs_nb/` so the clips land in `data/fleurs_nb/test/` |

Both corpora are published under the CC BY 4.0 licence.

### Prepare the 10-minute samples

```
uv run python prepare_en.py
uv run python prepare_nb.py
```

- `prepare_en.py` cuts the first 600 seconds of the AMI recording to `data/en_10min.wav` and writes
  the words spoken in that time (punctuation left out) to `data/en_10min.ref.txt`.
- `prepare_nb.py` joins FLEURS test clips in `test.tsv` order, with half a second of silence between
  them, until 600 seconds are reached: `data/nb_10min.wav` and `data/nb_10min.ref.txt`.

### Run

One setup on one file:

```
uv run python bench.py fw large-v3-turbo data/en_10min.wav --lang en
uv run python bench.py fw large-v3-turbo data/en_10min.wav --lang en --batch 8
uv run python bench.py ov OpenVINO/whisper-large-v3-turbo-int8-ov data/en_10min.wav --device GPU
```

- `fw` is faster-whisper on the processor; `--compute` (default `int8`), `--threads`, `--beam`
  (default 5) and `--batch` (batched inference when above 1) apply to it.
- `ov` is Whisper through OpenVINO; `--device` is `CPU`, `GPU` (integrated graphics) or `NPU`. The
  model is downloaded from Hugging Face by name.
- `--lang` fixes the language; leave it out to let the model detect it. `--label` names the row.

Each run appends one JSON line to `results.jsonl` (label, audio length, load and run seconds, speed,
word error rate when `<audio>.ref.txt` exists, language) and writes the transcript to `out/`.

All setups in one go, each on its sample:

```
bash run_en.sh
bash run_nb.sh
```

The word error rate on the AMI sample is high for every setup because the reference keeps fillers
and overlapping speech; use it to compare setups, not as an absolute measure.

## Test 2: summary quality

### Input files

- A meeting transcript as a plain text file, for example in `fixtures/private/` at the repo root.
  Meeting transcripts are private: keep them there, never in a tracked folder.
- Optional: your notes for that meeting (`--notes`), and a template file (`--template`) instead of
  the app's default summary template.

### Requirements

- The service's dependencies, used from `../service` with all extras.
- For `--ollama`: Ollama running on this PC with the named models pulled (`ollama pull <model>`).
  The Ollama address comes from the service's `settings.json` (see `../service/README.md`).
- For `--claude`: Claude Code installed and signed in. The transcript is sent to Claude only when
  `--claude` is given.

### Run

From the repo root:

```
uv run --project service --all-extras python phase0/compare_summaries.py \
    fixtures/private/meeting-en.txt --ollama qwen3:14b gemma3:12b --claude
```

`--num-ctx` sets the Ollama context size (default 16384). A transcript longer than an engine can
take is summarized in parts first, exactly as the app does. Each summary is written to
`out/summaries/<transcript>__<engine>-<model>.md`, and its time and number of engine calls are
appended to `out/summaries/timings.jsonl`.

Compare the summaries on four points: are the decisions right, are the action items complete, is
anything invented, and how long did it take.
