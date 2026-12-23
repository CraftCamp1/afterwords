# Transcript quality results

Newest first. Measured with `run.py` and the shipped speech model on a processor, not on built-in
graphics. Each sample is one five-minute recording, so a difference of a few words means nothing.

## 2026-12-23, first run

| Sample | Wrong words | Largest reasons |
| --- | --- | --- |
| Norwegian parliament, 20170207 | 14.2 % of 635 | misheard, left out |
| English meeting ES2004a | 20.7 % of 381 | cut away, two people at once, misheard |
| English meeting IS1009b | 16.1 % of 735 | left out, misheard, two people at once |
| English meeting TS3003c | 9.6 % of 450 | misheard, left out, added |

Many of these are harmless: "going to" for "gonna", "25" for "twenty five", and half words nobody would
want in a transcript.

**Quiet recordings (fixed).** Voice detection misses quiet speech. ES2004a lowered by 30 dB lost every
word; with the track raised before voice detection it had 30.7 % wrong. Recordings at an ordinary level
are not touched. Raised white noise, hum and the room sound between words gave no false speech. Not
tested: a microphone that faintly picks up the other side of a call, which may now be written as "me".

**Invented subtitle credit (fixed).** The Norwegian sample ended with "Teksting av Nicolai Winther", which
nobody said. Such lines are now left out: 14.2 % became 13.5 %.

**Not worth changing now.** At an ordinary level voice detection cuts away 0.8 % of the words in 20
minutes of each English meeting. A lower threshold saves some of them but gives the model more silence, in
which it invents text.

## Next

1. Words lost when two people talk at once, and people far from the microphone.
2. The word list: whether names come out right more often with it, on samples with many names.
3. A larger model for the hard parts only, weighed against the time it takes.
4. More samples, real Norwegian meetings above all.
