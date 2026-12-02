#!/usr/bin/env bash
# English speed test: every setup on the same 10-minute meeting clip.
set -u
cd "$(dirname "$0")"
A=data/en_10min.wav
run() { echo ">> $*"; uv run python bench.py "$@" 2>&1 | tail -1; }
run fw large-v3-turbo $A --lang en
run fw large-v3-turbo $A --lang en --batch 8
run fw distil-large-v3 $A --lang en
run fw distil-large-v3 $A --lang en --batch 8
run fw distil-whisper/distil-large-v3.5-ct2 $A --lang en --batch 8
run fw medium $A --lang en
run fw small $A --lang en --batch 8
run ov OpenVINO/whisper-large-v3-turbo-int8-ov $A --lang en --device GPU
run ov OpenVINO/whisper-large-v3-turbo-int8-ov $A --lang en --device NPU
run ov OpenVINO/whisper-large-v3-turbo-int8-ov $A --lang en --device CPU
run ov OpenVINO/distil-whisper-large-v3-int8-ov $A --lang en --device GPU
