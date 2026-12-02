# Phase 0 results

Measured on a Core Ultra 7 356H (16 cores, 32 GB RAM, integrated graphics). Raw rows are in
`results.jsonl`. Pass mark from the plan: at least 3.6 times real time.

Read the numbers with these limits in mind:

- One run per setup, and other light work ran on the PC at the same time. Treat speeds as plus or
  minus 10 to 15 %.
- Word error rate (WER) compares setups with each other. It is not an absolute quality score: the
  English reference keeps fillers and overlapping speech, which every model drops.
- The first load of each model includes its download.

## Test 1, English: 10 minutes of a four-person meeting (AMI ES2004a)

| Setup | Speed | WER |
| --- | --- | --- |
| OpenVINO, distil-large-v3 int8, integrated graphics | 56.7x | 28.3 % |
| OpenVINO, large-v3-turbo int8, integrated graphics | 33.1x | 26.8 % |
| faster-whisper small, CPU, batch 8 | 18.7x | 34.0 % |
| faster-whisper small, CPU | 10.1x | 32.4 % |
| faster-whisper distil-large-v3, CPU, batch 8 | 9.7x | 29.1 % |
| faster-whisper distil-large-v3.5, CPU, batch 8 | 9.4x | 27.7 % |
| faster-whisper large-v3-turbo, CPU, batch 8 | 9.1x | 30.3 % |
| faster-whisper distil-large-v3, CPU | 7.2x | 31.5 % |
| OpenVINO, large-v3-turbo int8, AI chip (NPU) | 6.2x | 28.9 % |
| OpenVINO, large-v3-turbo int8, CPU | 5.4x | 26.8 % |
| faster-whisper large-v3-turbo, CPU | 5.4x | 29.1 % |
| faster-whisper medium, CPU | 3.9x | 32.1 % |

All faster-whisper runs use int8. The NPU needed 9 minutes to compile the model on first load.

## Test 1, Norwegian: 10 minutes of read speech (FLEURS nb_no)

| Setup | Speed | WER |
| --- | --- | --- |
| OpenVINO, large-v3-turbo int8, integrated graphics | 35.8x | 8.2 % |
| faster-whisper large-v3-turbo, CPU, batch 8 | 4.3x | 20.2 % |
| faster-whisper large-v3-turbo, CPU, batch 8, language detected | 4.2x | 20.2 % |
| faster-whisper NB-Whisper large, CPU, batch 8 | 2.6x | 28.8 % |
| faster-whisper NB-Whisper large, CPU | 1.0x | 17.6 % |

Language detection picked Norwegian correctly. The gap between the two large-v3-turbo rows
(8 % against 20 %) is larger than the model alone explains and is not understood yet; the batched
faster-whisper runs cut the audio with voice detection, which may hurt on joined clips.

## What this points to

- Every setup except NB-Whisper on the CPU passes. A 90-minute meeting takes about 10 minutes with
  faster-whisper large-v3-turbo batched on the CPU, and under 3 minutes with OpenVINO on the
  integrated graphics.
- OpenVINO on the integrated graphics is 4 to 8 times faster than the CPU and at least as
  accurate in both languages. The plan names faster-whisper; switching the default is a decision
  to confirm. Not yet checked for OpenVINO: segment timestamps good enough for merging two
  tracks, behaviour on long silences, the custom word list, and the load on a PC that is in a call.
- NB-Whisper large is too slow on the CPU (1.0x to 2.6x). It would need an OpenVINO conversion to
  be usable; not tested.
- distil-large-v3 is English-only and about as accurate as large-v3-turbo here, so one
  multilingual model (large-v3-turbo) for everything is the simpler default.

## Test 2: summary quality

Not compared yet. The Jamie transcript and summary are in `fixtures/private/`. Ollama is not
installed, so no local model could be run.
