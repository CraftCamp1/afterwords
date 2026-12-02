#!/usr/bin/env bash
# Norwegian speed test on the 10-minute FLEURS sample.
set -u
cd "$(dirname "$0")"
A=data/nb_10min.wav
run() { echo ">> $*"; uv run python bench.py "$@" 2>&1 | tail -1; }
run fw NbAiLab/nb-whisper-large $A --lang no --batch 8
run fw NbAiLab/nb-whisper-large $A --lang no
run fw large-v3-turbo $A --lang no --batch 8
run ov OpenVINO/whisper-large-v3-turbo-int8-ov $A --lang no --device GPU
run fw large-v3-turbo $A --batch 8 --label fw:large-v3-turbo:int8:b8:autodetect
