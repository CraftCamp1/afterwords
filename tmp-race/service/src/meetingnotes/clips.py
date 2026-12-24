"""A few seconds of one speaker's voice, for putting a name to it."""

import io
import sqlite3

import soundfile as sf

from meetingnotes import store
from meetingnotes.pipeline import track_paths

CLIP_MS = 8000


def speaker_clip(conn: sqlite3.Connection, meeting_id: int, label: str) -> bytes:
    """The start of the speaker's longest line, as a WAV file. KeyError without such a speaker;
    ValueError when the speaker has no lines or the audio is gone."""
    if all(s.label != label for s in store.list_speakers(conn, meeting_id)):
        raise KeyError(label)
    meeting = store.get_meeting(conn, meeting_id)
    lines = [s for s in store.get_segments(conn, meeting_id, raw_labels=True) if s.speaker == label]
    if not lines:
        raise ValueError("this participant has no lines to play")
    longest = max(lines, key=lambda s: s.end_ms - s.start_ms)
    path = track_paths(meeting.audio_dir).get(longest.track)
    if meeting.audio_deleted_at or path is None or not path.is_file():
        raise ValueError("the audio was deleted, so there is nothing to play")
    with sf.SoundFile(str(path)) as audio:
        rate = audio.samplerate
        audio.seek(min(longest.start_ms * rate // 1000, audio.frames))
        frames = audio.read(min(longest.end_ms - longest.start_ms, CLIP_MS) * rate // 1000, dtype="int16")
    if not len(frames):
        raise ValueError("this participant has no lines to play")
    out = io.BytesIO()
    sf.write(out, frames, rate, format="WAV", subtype="PCM_16")
    return out.getvalue()
