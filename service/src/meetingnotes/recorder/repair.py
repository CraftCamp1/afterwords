"""Finish the header of a WAV track whose recorder died before closing it.

libsndfile writes the sizes in the header only at close, so after a crash the header says the data
chunk is empty while the samples are all in the file. Only the format this recorder writes is touched.
"""
import logging
import struct
from pathlib import Path

from meetingnotes.recorder.core import TARGET_RATE

log = logging.getLogger(__name__)

SAMPLE_BYTES = 2
# Longer than any meeting; a bigger data length means the file is not what we think it is.
MAX_HOURS = 12
MAX_DATA_BYTES = MAX_HOURS * 3600 * TARGET_RATE * SAMPLE_BYTES
_PCM = 1
_EXTENSIBLE = 0xFFFE


class DamagedTrackError(ValueError):
    pass


def repair_wav(path: Path) -> int:
    """Fix the RIFF and data sizes from the file size if they are wrong. Returns the number of frames.

    Raises DamagedTrackError, leaving the file as it was, when it is not a 16 kHz mono 16-bit WAV
    with the data chunk last, or the data length is not sane.
    """
    with open(path, "r+b") as f:
        size = f.seek(0, 2)
        f.seek(0)
        head = f.read(12)
        if len(head) < 12 or head[:4] != b"RIFF" or head[8:12] != b"WAVE":
            raise DamagedTrackError(f"{path.name}: not a WAV file")
        fmt_ok = False
        while True:
            chunk_at = f.tell()
            header = f.read(8)
            if len(header) < 8:
                raise DamagedTrackError(f"{path.name}: no data chunk")
            chunk_id, chunk_size = header[:4], struct.unpack("<I", header[4:])[0]
            if chunk_id == b"fmt ":
                fmt_ok = _is_our_format(f.read(min(chunk_size, 40)))
                f.seek(chunk_at + 8 + chunk_size + (chunk_size & 1))
            elif chunk_id == b"data":
                break
            else:
                f.seek(chunk_at + 8 + chunk_size + (chunk_size & 1))
        if not fmt_ok:
            raise DamagedTrackError(f"{path.name}: not a 16 kHz mono 16-bit WAV")

        data_at = f.tell()
        available = size - data_at
        if 0 < chunk_size <= available:
            # Finalised: trust the header, whatever follows the data.
            return chunk_size // SAMPLE_BYTES
        data_bytes = available - available % SAMPLE_BYTES
        if data_bytes > MAX_DATA_BYTES:
            raise DamagedTrackError(f"{path.name}: data length {available} bytes is not plausible")
        f.truncate(data_at + data_bytes)
        f.seek(4)
        f.write(struct.pack("<I", data_at + data_bytes - 8))
        f.seek(data_at - 4)
        f.write(struct.pack("<I", data_bytes))
    log.info("%s: header repaired, %d frames", path.name, data_bytes // SAMPLE_BYTES)
    return data_bytes // SAMPLE_BYTES


def _is_our_format(fmt: bytes) -> bool:
    if len(fmt) < 16:
        return False
    tag, channels, rate, _, block_align, bits = struct.unpack("<HHIIHH", fmt[:16])
    return (
        tag in (_PCM, _EXTENSIBLE)
        and channels == 1
        and rate == TARGET_RATE
        and bits == 8 * SAMPLE_BYTES
        and block_align == SAMPLE_BYTES
    )
