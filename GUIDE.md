# Using AfterWords

A short tour of what the app does and where to find it. For installing, engines and where your data is
kept, see `README.md`. For what leaves your PC and when, see `PRIVACY.md`. The pictures show
invented sample meetings.

## The window

- **Side menu** on the left: New meeting, Action items, Decision log, tags, the list of meetings,
  and Settings at the bottom. The button beside New meeting hides the menu.
- **Front page**: shown when no meeting is open. It has your latest meetings and your open action
  items.
- **Meeting page**: one meeting, with tabs for its summary, action items, your notes, the combined
  summary and its decisions. Under the title are its tags, its series and who took part.

![The front page with the latest meetings and open action items](docs/images/front-page.png)

## Before the first meeting: a summary engine

The app transcribes on your PC by itself, but it needs a summary engine to write summaries and answer
questions. The first screen asks you to choose one; you can change it later in Settings.

**Claude with your own API key** (the quickest to set up, paid per use):

1. Make an account in the Claude Console at [platform.claude.com](https://platform.claude.com).
2. Under Billing, add credit. Use is charged from it, per meeting summarized.
3. Under Limits, set a monthly spend limit, so a leaked key costs no more than that.
4. Under API keys, create a key and copy it.
5. In AfterWords, choose **Claude (API key)** and paste the key. It is kept in Windows Credential
   Manager, and the app never shows it again.

**Ollama on this PC** (free, and the text never leaves the PC, but slower and it needs a strong PC):

1. Install Ollama from [ollama.com](https://ollama.com) and start it.
2. In a terminal, pull a model, for example `ollama pull qwen3:14b`.
3. In AfterWords, choose **Ollama on this PC** and type the model's name.

**An OpenAI-compatible service**: choose it and enter the service's address, the model and, if it
needs one, a key. The service's own pages say what to use.

## Record a meeting

1. Choose **New recording** at the bottom of the window. Tell the others that you record.
2. Type notes while the meeting runs if you want. They are saved as you type. Paste a screenshot
   with Ctrl+V to keep a picture with them.
3. Stop the recording. The app transcribes it on your PC and then asks your summary engine for a
   summary. The status line shows which step it is on.

The first recording downloads the speech model once (about 830 MB). You can also import an audio file,
or make a meeting with notes only and no recording.

While you record, the bar at the bottom shows the time and has Pause and Stop. When you work in
another program, a small recording window stays on top of the screen with the same buttons. Drag it
where you want it.

![A meeting being recorded, with the recording bar at the bottom](docs/images/recording.png)

## Read a meeting

| Tab or button | What it holds |
| --- | --- |
| Summary | The summary. Click the text to correct it. Earlier versions are kept. |
| Action items | The meeting's action items, to tick, edit or add to. |
| Your notes | What you typed, and the pictures you added. Click a picture to see it large. |
| Combined summary | Your notes and notes from others, combined into one text. Edit switches to the text editor. |
| Decisions | The decisions found in the summary, for the decision log. |
| Differences | Where the notes disagree, once notes have been compared. |
| Transcript | Opens the transcript beside the page. A time chip in an answer or a search hit jumps to its line. |
| Ask | Ask a question about this meeting. The answer points to the lines it builds on. |

A new summary can be written with another template or engine from the meeting's top bar. Templates
are edited in Settings.

**Participants** under the title lists who took part. Add a name with the plus, and change names with
**Rename participants**.

![A meeting with its summary and the transcript beside it](docs/images/meeting.png)

![Notes with two pictures under them](docs/images/notes-pictures.png)

## Compare notes with others

1. Open the meeting's **Combined summary** tab and paste the notes someone else took.
2. Choose **Compare and combine**. You get one combined summary and a list of differences.
3. Under **Differences**, pick which version is right where the notes disagree. The recording's own
   words are shown beside each one when there is a recording.
4. Choose **Update combined summary with your choices**.

**Compare notes** in the New meeting menu does the same without a recording, for two or more sets of
pasted notes.

![The combined summary of a meeting](docs/images/combined-summary.png)

## Action items

Action items from a summary are listed on the meeting's own tab and on the **Action items** page in
the side menu, grouped as overdue, this week, later and no date. Tick one when it is done. Owner,
deadline and text can be edited, and you can add items by hand. Drag the edge of a column heading to
make the column wider or narrower.

![The action items page](docs/images/action-items.png)

## Decision log

A decision log follows a meeting series, such as a weekly meeting with the same customer.

1. On a meeting's **Decisions** tab, put the meeting in a series.
2. For each decision line, choose whether it is new, changes an earlier decision, or drops one.
   Nothing goes into the log until you confirm it.
3. **Decision log** in the side menu shows each decision of the series as it stands now. Open one to
   see its history: when it was agreed, changed or dropped, and in which meeting. **By meeting** shows
   the same log meeting by meeting, newest first.
4. If a line got the wrong label, click its label (Agreed, Changed, Dropped) to correct it or to take
   the line out of the log. The bin on a decision deletes the whole decision with its history.
   **Add decision** adds one that no meeting stands behind, with its date.

**Export** on that page writes the log as a Word or Markdown file, or prints it (choose "Save as PDF"
in the print dialog for a PDF). The file holds only the decisions, their dates and the series name,
plus who decided if you tick that. It never holds anything from a transcript.

![The decision log of a meeting series, one decision open with its history](docs/images/decision-log.png)

## Search

The search box at the top of the window (Ctrl+K) searches transcripts, summaries and notes in all
meetings. A hit opens the meeting at that place. The filters for space, tag and date also apply to
the search.

## Share a meeting

The meeting's **More** menu has:

- **Copy**: pick the parts and copy them as one text, for pasting into a chat or a notes app. Your
  choice is remembered.
- **Export contains**: what a file holds. Executive summary, Full summary or Combined summary.
  Exported files never hold the transcript.
- **Send to**: Markdown file, Word file, Print or PDF, Obsidian and Logseq. A file asks which folder
  to save in. Obsidian and Logseq show once they are set up in Settings > Export, which lists the steps.

Settings > Export has the usual folder and can export many meetings at once.

![The More menu with what an export contains and where it goes](docs/images/share-menu.png)

## Keep things tidy

- **Spaces** keep work and private meetings apart. The side menu shows one space at a time.
- **Tags** group meetings across spaces.
- **Archive** hides a meeting from the list without deleting it. Settings > Old meetings can archive
  or delete old meetings by age; both rules are off until you turn them on.
- **Backup** in Settings copies your meetings, settings and audio to a folder you choose.

## Good to know

- A transcript has mistakes. Read a summary before you send it to others.
- **Label speakers** tells the other participants apart. It is optional, takes extra time and can
  mix people up.
- Pictures in notes stay in the app for now. They are not part of exported files.
- The audio is deleted 24 hours after it is transcribed unless you change that in Settings.
