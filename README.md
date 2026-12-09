# AfterWords

A Windows desktop app that records a meeting, transcribes it on your PC and writes a summary with
action items. You can also take notes without recording, compare your notes with the recording, ask
questions about a meeting and search across all of them.

Your meetings are stored in one database file on your own PC. Nothing is shared between people who use the
app: each person has their own database and their own engine key.

![A meeting in AfterWords, with sample data](docs/images/meeting.png)

How to use it is in [GUIDE.md](GUIDE.md).

## What you need

- Windows 10 or 11, 64-bit.
- About 450 MB for the app and about 830 MB for the speech model, which is downloaded the first time
  you record or transcribe.
- A microphone. The other participants are recorded from the computer's own audio, so no meeting bot
  joins the call.
- One summary engine, see below.

There is no Mac or Linux version.

## Install

1. Run `AfterWords_<version>_x64-setup.exe`. It installs for your user only and needs no
   administrator rights, and nothing else has to be installed first.
2. The installer is not code signed, so Windows shows "Windows protected your PC" the first time.
   Choose More info, then Run anyway. Only do this for a file you got from someone you trust.
3. Start the app and choose a summary engine on the first screen. You can change it later in Settings.

## Summary engines

The recording is always transcribed on your PC. The engine writes the summary from the transcript and
your notes, and the app shows where that text goes before it is sent.

| Engine | Where the text goes | What you need |
| --- | --- | --- |
| Claude (API key) | Anthropic | Your own API key |
| OpenAI-compatible service | The address you enter | Its address, a model and, if it needs one, a key |
| Ollama on this PC | Stays on this PC | Ollama installed separately, and a model |

Keys are kept in Windows Credential Manager, never in a file. With no Claude key saved, the app uses
the key in the `ANTHROPIC_API_KEY` environment variable, if there is one (set it before starting the
app). Set a monthly spend limit in the Anthropic Console, so a leaked key costs no more than that.

## Before you record

- Tell the other participants that the meeting is recorded.
- For work meetings, and for meetings with people outside your organisation, check what your employer
  allows, both for recording and for sending the text to an engine that is not on your PC. If in
  doubt, use the engine that stays on the PC.
- You are responsible for what you record and where you send the text. `PRIVACY.md` lists what
  leaves your PC and when.

## Where things are kept

| What | Where |
| --- | --- |
| Meetings, notes, summaries, and the audio until it is deleted (24 hours after transcription by default) | `%LOCALAPPDATA%\MeetingNotes` |
| Speech model | `%USERPROFILE%\.cache\huggingface\hub\models--OpenVINO--whisper-large-v3-turbo-int8-ov` |
| Keys | Windows Credential Manager |

Uninstalling removes the app and leaves these in place. To remove them too, delete the `MeetingNotes`
folder and the speech model folder (not the whole `huggingface` folder, which other programs may use),
and remove the `MeetingNotes` entries in Credential Manager.

Settings has a backup of your meetings, settings and audio. It does not include keys, and restoring is
done by hand.

## Limits

- Windows only, and transcription speed depends on the PC. It is fastest with an Intel graphics chip
  and has not been tried on other hardware.
- A transcript has mistakes, more so with poor sound, several people talking at once, and names. Read
  a summary before you rely on it.
- Telling the other participants apart ("Label speakers") is optional, takes extra time and can mix
  people up.
- The first transcription needs an internet connection to download the speech model.
- Some company PCs block installers that are not code signed.
- There is no automatic update. A new version is a new installer.
- Old meetings are kept until you delete them, unless you turn on the rules under Settings, Old
  meetings.

## For developers

- `service/`: the local service (Python), see `service/README.md`.
- `ui/`: the interface and the desktop shell, see `ui/README.md`.
- `packaging/`: how the installer is built, see `packaging/README.md`.
- `THIRD_PARTY.md`: the libraries and models the app uses, with their licences.

The code is under the Apache License 2.0, see `LICENSE`. It is provided as is, without warranty, and
nothing in this repository is legal advice.
