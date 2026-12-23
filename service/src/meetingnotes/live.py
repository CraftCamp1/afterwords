"""The transcript of a recording while it runs, one short stretch at a time between the worker's jobs.

It only reads what the recorder has written, so nothing here can hold up or damage a recording. What is
done is kept, and the transcribe step goes on from there. A PC that cannot keep up stops trying, and the
rest is transcribed after the recording.
"""
import logging
import struct
import time
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path

import numpy as np

from meetingnotes import store
from meetingnotes.core.language import normalize_language
from meetingnotes.core.speech_level import gain_for, loud_level
from meetingnotes.models import Meeting, Track
from meetingnotes.pipeline import TRACK_FILES, PipelineContext, track_paths
from meetingnotes.ports import LiveTranscriber
from meetingnotes.recorder.core import TARGET_RATE

log = logging.getLogger(__name__)

SAMPLE_BYTES = 2
# The most audio looked at in one go, so catching up stays in short stretches.
READ_S = 120.0
# Detecting the language waits for this much speech, or for READ_S of audio with less in it.
DETECT_SPEECH_S = 15.0
# Silence is passed over in steps of this, to not write to the database at every look.
SKIP_S = 10.0
# Behind by this much, and no closer for GIVE_UP_AFTER_S: this PC cannot keep up.
MAX_LAG_S = 180.0
GIVE_UP_AFTER_S = 120.0
MAX_FAILURES = 3


class LiveTranscript:
    """Drives one worker's live work. step() does at most one stretch, so a waiting job is not held up."""

    def __init__(self, ctx: PipelineContext, clock: Callable[[], float] = time.monotonic) -> None:
        self.ctx = ctx
        self._clock = clock
        self._meeting_id: int | None = None
        self._failures = 0
        self._least_lag: tuple[float, float] | None = None
        self._heard_s = 0.0
        # The loudest each track has been: how quiet a track is does not show in a piece of it.
        self._levels: dict[Track, float] = {}

    def step(self) -> bool:
        """True when a stretch was transcribed, so there may be more to do at once."""
        transcriber = self.ctx.transcriber
        if not self.ctx.settings.live_transcript or not isinstance(transcriber, LiveTranscriber):
            return False
        meeting = next(iter(store.meetings_recording(self.ctx.conn)), None)
        # A model is never downloaded during a meeting.
        if meeting is None or not transcriber.model_presence().present:
            return False
        if meeting.id != self._meeting_id:
            self._start(meeting)
        done = store.live_transcript(self.ctx.conn, meeting.id)
        if done is not None and done.state == "off":
            return False
        try:
            return self._step(transcriber, meeting)
        except Exception as exc:
            self._failures += 1
            log.warning("meeting %d live transcript failed: %s", meeting.id, type(exc).__name__)
            if self._failures >= MAX_FAILURES:
                self._give_up(meeting.id, "it kept failing")
            else:
                store.set_live_busy(self.ctx.conn, meeting.id, False)
            return False

    def _start(self, meeting: Meeting) -> None:
        self._meeting_id = meeting.id
        self._failures = 0
        self._least_lag = None
        self._heard_s = 0.0
        self._levels = {}
        done = store.live_transcript(self.ctx.conn, meeting.id)
        if done is not None and done.busy:
            # The worker restarts only a few times, and the finished recording needs it.
            self._give_up(meeting.id, "the speech model ended the worker")

    def _step(self, transcriber: LiveTranscriber, meeting: Meeting) -> bool:
        conn = self.ctx.conn
        done = store.live_transcript(conn, meeting.id)
        position: dict[Track, float] = {
            "mic": done.mic_ms / 1000 if done else 0.0,
            "system": done.system_ms / 1000 if done else 0.0,
        }
        paths = track_paths(meeting.audio_dir)
        recorded = {track: recorded_s(paths[track]) for track in TRACK_FILES if track in paths}
        if self._too_slow(max((recorded[t] - position[t] for t in recorded), default=0.0)):
            self._give_up(meeting.id, "this PC does not keep up")
            return False
        if not meeting.language and not self._find_language(transcriber, meeting, paths, position):
            return False
        language = store.get_meeting(conn, meeting.id).language or ""
        words = store.get_words(conn)
        # The track that is furthest behind first.
        for track in sorted(recorded, key=lambda t: position[t] - recorded[t]):
            audio = read_track(paths[track], position[track], READ_S)
            gain = self._gain(track, audio)
            if gain > 1.0 and recorded[track] < READ_S:
                # A quiet microphone, or nobody has spoken into it yet: raising what it hears of the
                # others would write their words as the person's own.
                continue
            store.set_live_busy(conn, meeting.id, True)
            piece = transcriber.transcribe_next(audio, track, language=language, hotwords=words, gain=gain)
            store.set_live_busy(conn, meeting.id, False)
            if not piece.transcribed and piece.seconds < SKIP_S:
                continue
            offset_ms = round(position[track] * 1000)
            segments = [
                replace(s, start_ms=s.start_ms + offset_ms, end_ms=s.end_ms + offset_ms)
                for s in piece.segments
            ]
            store.add_live_segments(
                conn, meeting.id, track, segments, offset_ms + round(piece.seconds * 1000)
            )
            if piece.transcribed:
                self._failures = 0
                return True
        return False

    def _find_language(
        self,
        transcriber: LiveTranscriber,
        meeting: Meeting,
        paths: dict[Track, Path],
        position: dict[Track, float],
    ) -> bool:
        conn = self.ctx.conn
        heard_s = sum(recorded_s(path) for path in paths.values())
        if heard_s - self._heard_s < SKIP_S:
            return False
        self._heard_s = heard_s
        tracks = {track: read_track(paths[track], position[track], READ_S) for track in paths}
        full = any(len(audio) >= READ_S * TARGET_RATE for audio in tracks.values())
        heard = [(audio, self._gain(track, audio) if full else 1.0) for track, audio in tracks.items()]
        store.set_live_busy(conn, meeting.id, True)
        language = transcriber.live_language(heard, 0.0 if full else DETECT_SPEECH_S)
        store.set_live_busy(conn, meeting.id, False)
        if language is not None:
            store.update_meeting(conn, meeting.id, language=normalize_language(language))
            log.info("meeting %d live transcript: language found", meeting.id)
            return True
        if full:
            # A long silence at the start: go on after it, but keep what a word may have begun in.
            for track, audio in tracks.items():
                end_s = position[track] + max(0.0, len(audio) / TARGET_RATE - SKIP_S)
                store.add_live_segments(conn, meeting.id, track, [], round(end_s * 1000))
        return False

    def _gain(self, track: Track, audio: np.ndarray) -> float:
        self._levels[track] = max(self._levels.get(track, 0.0), loud_level(audio))
        return gain_for(self._levels[track])

    def _too_slow(self, lag_s: float) -> bool:
        if lag_s <= MAX_LAG_S:
            self._least_lag = None
            return False
        now = self._clock()
        if self._least_lag is None or lag_s < self._least_lag[0]:
            self._least_lag = (lag_s, now)
        return now - self._least_lag[1] > GIVE_UP_AFTER_S

    def _give_up(self, meeting_id: int, why: str) -> None:
        store.end_live_transcript(self.ctx.conn, meeting_id)
        log.info("meeting %d live transcript ended (%s), the rest comes later", meeting_id, why)


def recorded_s(path: Path) -> float:
    """Seconds of sound in a track that is still being written. Its header says 0 until it is closed."""
    try:
        size = path.stat().st_size
    except OSError:
        return 0.0
    return max(0, size - _header_bytes(path)) / SAMPLE_BYTES / TARGET_RATE


def read_track(path: Path, start_s: float, most_s: float) -> np.ndarray:
    """Up to most_s of a track that is still being written, from start_s. The file is open only
    for the read, so it never stands in the way of the recorder or of deleting the audio."""
    first = round(start_s * TARGET_RATE) * SAMPLE_BYTES
    try:
        header = _header_bytes(path)
        with open(path, "rb") as f:
            f.seek(header + first)
            data = f.read(round(most_s * TARGET_RATE) * SAMPLE_BYTES)
    except OSError:
        return np.zeros(0, dtype=np.float32)
    whole = len(data) - len(data) % SAMPLE_BYTES
    return np.frombuffer(data[:whole], dtype="<i2").astype(np.float32) / 32768.0


def _header_bytes(path: Path) -> int:
    """Where the samples start: after the 'data' chunk's own header."""
    with open(path, "rb") as f:
        head = f.read(4096)
    at = 12
    while at + 8 <= len(head):
        if head[at : at + 4] == b"data":
            return at + 8
        size = struct.unpack("<I", head[at + 4 : at + 8])[0]
        at += 8 + size + (size & 1)
    return len(head)
