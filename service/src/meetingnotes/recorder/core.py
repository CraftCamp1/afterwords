"""Two-track recorder logic: timeline alignment, pause, device loss. No audio library imports.

Both tracks follow one clock-driven timeline: a track that delivers no data (loopback while nothing
plays, a device that vanished) is padded with silence up to the clock, so a sample index means the
same moment in mic.wav and system.wav.
"""
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

import numpy as np
import soundfile as sf

from meetingnotes.models import Track

log = logging.getLogger(__name__)

TARGET_RATE = 16_000
# Data lags the clock by the device latency; padding only beyond this keeps late data from landing
# after silence. It also caps how far a track may run ahead of the clock (device clock drift).
SLACK_S = 0.1
RETRY_FIRST_S = 0.5
RETRY_MAX_S = 5.0
_PAD_CHUNK = TARGET_RATE * 10

State = Literal["idle", "recording", "paused", "stopped"]


class DeviceLost(Exception):
    pass


class RecorderStateError(RuntimeError):
    pass


class AudioSource(Protocol):
    """A capture device.

    open() resolves the device (again, after a loss) and returns its sample rate. read() returns all
    frames available now without blocking, float32 shaped (frames,) or (frames, channels), possibly
    empty. Any exception from open() or read() means the device is gone; the recorder closes it and
    retries open() later.
    """

    def open(self) -> int: ...

    def read(self) -> np.ndarray: ...

    def close(self) -> None: ...


@dataclass(frozen=True)
class RecorderStatus:
    state: State
    elapsed_ms: int
    mic_active: bool
    system_active: bool


@dataclass(frozen=True)
class RecordingResult:
    mic_path: Path
    system_path: Path
    duration_ms: int


def to_mono(samples: np.ndarray) -> np.ndarray:
    data = np.asarray(samples, dtype=np.float32)
    if data.ndim == 2:
        data = data.mean(axis=1, dtype=np.float32)
    return data.reshape(-1)


class LinearResampler:
    """Streaming linear interpolation; keeps its phase across blocks so block edges leave no seams.

    No anti-alias filter: content above 8 kHz folds back, which is acceptable for speech.
    """

    def __init__(self, source_rate: int, target_rate: int = TARGET_RATE):
        self.source_rate = source_rate
        self._step = source_rate / target_rate
        self._pos = 0.0  # next output position, in input-sample units relative to this block's start
        self._prev: float | None = None

    def process(self, block: np.ndarray) -> np.ndarray:
        n = len(block)
        if n == 0:
            return np.zeros(0, dtype=np.float32)
        if self._prev is None:
            ext, offset = block, 0
        else:
            ext, offset = np.concatenate(([self._prev], block)).astype(np.float32), 1
        last = n - 1
        self._prev = float(block[-1])
        if self._pos > last:
            self._pos -= n
            return np.zeros(0, dtype=np.float32)
        count = int(np.floor((last - self._pos) / self._step)) + 1
        positions = self._pos + np.arange(count) * self._step
        out = np.interp(positions + offset, np.arange(len(ext)), ext)
        self._pos = positions[-1] + self._step - n
        return out.astype(np.float32)


class TrackWriter:
    """16 kHz mono 16-bit WAV, fed with blocks at any device rate."""

    def __init__(self, path: Path, rate: int = TARGET_RATE):
        self.path = path
        self.rate = rate
        self.frames = 0
        self._resampler: LinearResampler | None = None
        self._file = sf.SoundFile(path, "w", samplerate=rate, channels=1, subtype="PCM_16")

    def write(
        self, samples: np.ndarray, source_rate: int, *, end_at: int | None = None, limit: int | None = None
    ) -> int:
        """Append a block; with end_at, pad first so the block ends there. Frames past limit are dropped."""
        if self._resampler is None or self._resampler.source_rate != source_rate:
            self._resampler = LinearResampler(source_rate, self.rate)
        out = self._resampler.process(to_mono(samples))
        if end_at is not None:
            self.pad_to(end_at - len(out))
        if limit is not None:
            out = out[: max(0, limit - self.frames)]
        return self._append(out)

    def restart_stream(self) -> None:
        # A reopened device is not continuous with the old one, so interpolating across would be wrong.
        self._resampler = None

    def pad_to(self, frames: int) -> None:
        while self.frames < frames:
            self._append(np.zeros(min(frames - self.frames, _PAD_CHUNK), dtype=np.float32))

    def close(self) -> None:
        if not self._file.closed:
            self._file.close()

    def _append(self, data: np.ndarray) -> int:
        if len(data):
            self._file.write(np.clip(data, -1.0, 1.0))
            self.frames += len(data)
        return len(data)


@dataclass
class _Track:
    name: Track
    source: AudioSource
    writer: TrackWriter | None = None
    rate: int = 0
    active: bool = False
    retry_at: float = 0.0
    backoff: float = RETRY_FIRST_S
    starved: bool = False


class Recorder:
    """Records mic and system audio to out_dir/mic.wav and out_dir/system.wav on one timeline.

    With poll_interval=None no thread is started and the caller drives it with step(), as tests do.
    """

    def __init__(
        self,
        out_dir: Path,
        mic: AudioSource,
        system: AudioSource,
        clock: Callable[[], float] = time.monotonic,
        *,
        poll_interval: float | None = 0.05,
    ):
        self.out_dir = Path(out_dir)
        self._clock = clock
        self._poll_interval = poll_interval
        self._tracks = (_Track("mic", mic), _Track("system", system))
        self._state: State = "idle"
        self._banked_s = 0.0
        self._since: float | None = None
        self._lock = threading.RLock()
        self._halt = threading.Event()
        self._thread: threading.Thread | None = None
        self._slack = int(SLACK_S * TARGET_RATE)

    def start(self) -> None:
        with self._lock:
            self._require("start", "idle")
            self.out_dir.mkdir(parents=True, exist_ok=True)
            try:
                for track in self._tracks:
                    track.writer = TrackWriter(self.out_dir / f"{track.name}.wav")
            except Exception:
                self._close_writers()
                raise
            now = self._clock()
            for track in self._tracks:
                self._open(track, now)
            self._since = now
            self._state = "recording"
        if self._poll_interval is not None:
            self._thread = threading.Thread(target=self._run, name="recorder", daemon=True)
            self._thread.start()

    def pause(self) -> None:
        with self._lock:
            self._require("pause", "recording")
            now = self._clock()
            self._poll(now)
            self._banked_s = self._elapsed_s(now)
            self._since = None
            self._state = "paused"
            target = self._target(now)
            for track in self._tracks:
                track.writer.pad_to(target)

    def resume(self) -> None:
        with self._lock:
            self._require("resume", "paused")
            now = self._clock()
            self._drain(now)
            self._since = now
            self._state = "recording"

    def stop(self) -> RecordingResult:
        with self._lock:
            self._require("stop", "recording", "paused")
            now = self._clock()
            if self._state == "recording":
                self._poll(now)
                self._banked_s = self._elapsed_s(now)
                self._since = None
            self._state = "stopped"
        self._halt.set()
        if self._thread is not None:
            self._thread.join()
        with self._lock:
            mic, system = self._tracks
            # Equal length: the clock target, or the longer track if one ran ahead within the slack.
            final = max(self._target(now), mic.writer.frames, system.writer.frames)
            try:
                for track in self._tracks:
                    track.writer.pad_to(final)
            finally:
                self._close_writers()
                for track in self._tracks:
                    if track.active:
                        self._close_source(track)
            log.info("recording stopped, %d frames per track", final)
            return RecordingResult(mic.writer.path, system.writer.path, final * 1000 // TARGET_RATE)

    def status(self) -> RecorderStatus:
        with self._lock:
            live = self._state in ("recording", "paused")
            mic, system = self._tracks
            return RecorderStatus(
                state=self._state,
                elapsed_ms=round(self._elapsed_s(self._clock()) * 1000),
                mic_active=live and mic.active,
                system_active=live and system.active,
            )

    def step(self) -> None:
        """One poll: read both sources, pad to the clock, retry lost sources."""
        with self._lock:
            now = self._clock()
            if self._state == "recording":
                self._poll(now)
            elif self._state == "paused":
                self._drain(now)

    def _run(self) -> None:
        while not self._halt.wait(self._poll_interval):
            try:
                self.step()
            except Exception:
                log.exception("recorder poll failed; files are finished at stop")
                return

    def _require(self, action: str, *states: State) -> None:
        if self._state not in states:
            raise RecorderStateError(f"cannot {action}: recorder is {self._state}")

    def _elapsed_s(self, now: float) -> float:
        running = now - self._since if self._since is not None else 0.0
        return self._banked_s + max(0.0, running)

    def _target(self, now: float) -> int:
        return round(self._elapsed_s(now) * TARGET_RATE)

    def _poll(self, now: float) -> None:
        target = self._target(now)
        for track in self._tracks:
            if not track.active and now >= track.retry_at:
                self._open(track, now)
            if track.active:
                block = self._read(track, now)
                if block is not None and len(block):
                    # After a quiet spell the first block is the newest audio, so it ends at the clock.
                    end_at = target if track.starved else None
                    track.writer.write(block, track.rate, end_at=end_at, limit=target + self._slack)
                    track.starved = False
                else:
                    track.starved = True
            track.writer.pad_to(target - self._slack if track.active else target)

    def _drain(self, now: float) -> None:
        # Paused time is cut from both tracks: whatever arrives meanwhile is discarded.
        for track in self._tracks:
            if not track.active and now >= track.retry_at:
                self._open(track, now)
            if track.active:
                self._read(track, now)

    def _read(self, track: _Track, now: float) -> np.ndarray | None:
        try:
            return track.source.read()
        except Exception as exc:
            log.warning("%s source lost (%s), retrying", track.name, type(exc).__name__)
            self._close_source(track)
            track.active = False
            track.backoff = RETRY_FIRST_S
            track.retry_at = now + track.backoff
            return None

    def _open(self, track: _Track, now: float) -> None:
        try:
            rate = int(track.source.open())
            if rate <= 0:
                raise DeviceLost(f"invalid sample rate {rate}")
        except Exception as exc:
            track.active = False
            track.retry_at = now + track.backoff
            log.warning(
                "%s source unavailable (%s), retry in %.1f s", track.name, type(exc).__name__, track.backoff
            )
            track.backoff = min(track.backoff * 2, RETRY_MAX_S)
            return
        track.rate = rate
        track.active = True
        track.backoff = RETRY_FIRST_S
        track.starved = True
        track.writer.restart_stream()
        log.info("%s source open at %d Hz", track.name, rate)

    def _close_source(self, track: _Track) -> None:
        try:
            track.source.close()
        except Exception as exc:
            log.debug("%s source close failed: %s", track.name, type(exc).__name__)

    def _close_writers(self) -> None:
        for track in self._tracks:
            if track.writer is not None:
                track.writer.close()
