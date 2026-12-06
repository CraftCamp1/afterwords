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
  accurate in both languages. It is now the service's default transcriber (see "OpenVINO checks"
  below for timestamps, silence, the word list and language detection). Still not checked: the
  load on a PC that is in a call, a real two-track meeting, and a 90-minute track.
- NB-Whisper large is too slow on the CPU (1.0x to 2.6x). It would need an OpenVINO conversion to
  be usable; not tested.
- distil-large-v3 is English-only and about as accurate as large-v3-turbo here, so one
  multilingual model (large-v3-turbo) for everything is the simpler default.

## OpenVINO checks

Run with the service's `OpenVinoTranscriber` (large-v3-turbo int8, integrated graphics), same
samples and WER normalisation as above. Each check is a single run on one or two samples.

**Silence.** On its own the model invents text in silence: 90 s of near-silence, 60 s of speech
and 120 s of near-silence gave "Thank you." for every silent 30 s window. The service therefore runs
voice detection first (Silero, 0.8 s for 10 minutes on the CPU) and sends only speech to the model:
neighbouring speech regions are joined when the pause between them is 5 s or less and the window
stays within 30 s; longer silence never reaches the model. On the same mix: no text in the silent
parts, speech segments from 89.9 s to 149.8 s (the excerpt starts mid-word, and detection pads
speech by 0.4 s). With a denser speech excerpt: 14 segments, all between 89.9 s and 149.3 s.

**Speed and accuracy with voice detection.**

| Sample | Speed | WER | Pipeline alone |
| --- | --- | --- | --- |
| English | 41 to 46x | 27.7 % | 33.1x, 26.8 % |
| Norwegian, language detected | 39 to 46x | 8.0 % | 35.8x, 8.2 % |

Speed includes voice detection, not the model load. The window and padding comparisons are single
runs on these two samples, so treat them as hints: gluing speech from different times into one
30 s window (what batched faster-whisper does) gave 12.7 % in Norwegian, one window per region
10.4 %; 0.8 s padding gave 25.9 % in English but 12.8 % in Norwegian, so 0.4 s stays.

**Timestamps.** Checked for order and against one known offset (the silence mix), not measured
against a reference. Segments average about 2.7 s and come in order. Each window is one stretch of
the track, so mapping back is an offset; times are clamped to the window. A chunk the model never
closed (end -1, seen when it loops) runs to the window's end.

**Language detection.** OpenVINO reports a plain code (`en`, `no`). Detection reads one token from
up to three speech windows per track; `en` and `no` were right on these two samples, in 1 to 3 s.

Detection must get at most 30 s of audio: with one new token the pipeline never finished on a
75 s stretch of unbroken speech (found on the first real recording; the samples all had pauses).

**Word list.** Passed as `hotwords`, which OpenVINO puts in front of every window, sharing the
model's 448 tokens with the text: at about 440 tokens the call is refused, at about 380 a window's
text was cut short. The service keeps the first 150 tokens (about 75 ordinary English words, 40 to
50 product names or acronyms, 25 Norwegian compounds or ids). It changes the output: "gonna, wanna,
whiteboard" gave "gonna" 9 times (WER 27.7 % to 24.8 %). 53 technical terms (42 kept) gave 26.9 %,
and none appeared in the text. A list of 20 made-up words ("Term0, Term1, ...") made the model
repeat "Term1" until the token limit in one window: invented text. Such a window (text that
compresses more than 2.4 times, Whisper's own loop threshold) is now done again without the list;
on that window the redo was clean. No real chunk from these runs came near the threshold (highest
1.7). If a call fails with the list, the list is left out for the rest of the track.

**Model load and device failures.** Compiling for the integrated graphics takes about 4 s; with
OpenVINO's model cache (in the data folder) 1 to 2 s. If the model cannot be loaded on the device,
the CPU is used. If the device fails during a run, that window is done again on the CPU and the
next track tries the device again; this path is covered by tests only, not by a real device
failure.

## Test 2: summary quality

Not compared yet. The reference transcript and summary are in `fixtures/private/`. Ollama is not
installed, so no local model could be run.
