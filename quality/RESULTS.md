# Quality results

Newest first. Transcripts are measured with `run.py` and the shipped speech model on a processor, not on
built-in graphics. Each sample is one five-minute recording, so a difference of a few words means nothing.

## 2026-12-25, summaries of qwen3:14b

Measured with [`summaries/`](summaries/README.md) on GitHub's processors, `dev` at fc1f319. "Redo" is the same
meetings once more with another seed, as **Redo summary** does.

| | Invented (9) | Redo (9) | AMI (7) |
| --- | --- | --- | --- |
| Decisions found | 25 of 29 | 26 of 29 | 9 of 38 |
| Tasks found | 38 of 44 | 37 of 44 | 10 of 27 |
| Not in its list, but in the text | 10 | 7 | 31 |
| Items not on the list | 0 | 0 | 18 |
| Items in the other list | 16 | 20 | 3 |
| Fell for a trap | 0 of 36 | 1 of 36 | |
| Owner right in the app | 29 of 38 | 26 of 37 | |
| Owner named by the model | 37 of 38 | 36 of 37 | |
| Deadline right in the app | 21 of 38 | 22 of 37 | |
| Deadline named by the model | 37 of 38 | 34 of 37 | |
| Owner or deadline wrong in the app | 0 | 0 | |
| In the meeting's language | 3 of 9 | 3 of 9 | 7 of 7 |
| Ticks kept after Redo summary | 6 of 34 | | |
| Minutes for each | 6 | 4 | 52 |

**The language is wrong (#228).** Each meeting that is only in Norwegian, German, Swedish or Danish got an
English summary. The two English ones and the one that mixes Norwegian and English were right.

**The app loses what the model wrote (#219).** The model named nearly every owner and deadline. The app showed
three of four owners and little more than half of the deadlines. The rest are two people who share a task, "before
Christmas", "tonight", "week 2", and the owner written first. It never showed a wrong one.

**Redo summary loses the ticks (#222).** 28 of 34 ticked action items came back as new ones, because the model
words them in another way each time.

**Long meetings are thin.** In the AMI meetings most of what people noted is in the text under Topics, but not
in the lists. Many of AMI's decisions are facts from the start of the project, such as the price, so read these
numbers against another run and not as a mark. In one meeting the model found no action items and wrote that in a
sentence, which the app shows as an action item (#246).

**Tasks are also listed as decisions.** That is most of "in the other list". Nearly all of them are in the
right list too.

**Not seen here:** what #217 mended, German, Swedish and Danish headings, because the model wrote those summaries
in English. The code before it counts the same in these answers.

**How sure it is.** The same code and the same seed gave other words in 5 of the 9 meetings in another run, since
GitHub's machines differ, and one more or fewer found in most rows. Every item of two runs was read by hand. In the
first the count was wrong for 6 of 160 items of the invented meetings and 6 of 32 of AMI, and the patterns were
mended. In the answers that were new in the next run it was wrong for 1 of 85 and 5 of 30, mended too. So trust
the invented meetings more.

**Temperature 0 was tried first**, to get the same answer each time. One long meeting then ended without a summary
("did not shorten the text"), with answers of 3,700 tokens. With the model's own temperature it went well.

## 2026-12-24, the call in the microphone

Measured with `echo.py --every 8`: 23 loudspeakers and microphones of the AEC Challenge. The others speak
first, then the person and the others at once. The person's words are compared with what the model writes
of the person alone.

| | Before | With the call taken out |
| --- | --- | --- |
| Words of the others written as the person's | 506 | 12 |
| The person's words wrong while both talk | 54.7 % | 13.8 % |

The same with `--slips`, where the two tracks slip against each other twice:

| | One delay per half minute | With each slip found |
| --- | --- | --- |
| Words of the others written as the person's | 286 | 14 |
| The person's words wrong while both talk | 51.2 % | 15.3 % |

The first column depends much on where the slips fall. Other slips gave 102 words and 18.8 %, and one device,
where the model wrote the same words again and again, gave 71 of the 286. The second column had 13 and 17.7 %
with the other slips.

Most devices leave nothing of the others. The rest have a loudspeaker that distorts, or a delay that
changes all the time. A person much quieter than the loudspeakers loses more words.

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
are not touched. Raised white noise, hum and the room sound between words gave no false speech. A
microphone that picks up the other side of a call: see 2026-12-24.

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
