"""How much recording fits on the disk, for a warning when a recording starts."""
import logging
import shutil
from pathlib import Path

from meetingnotes.recorder.core import TARGET_RATE

log = logging.getLogger(__name__)

# Two tracks of 16-bit mono: about 230 MB an hour.
BYTES_PER_MIN = 2 * 2 * TARGET_RATE * 60
# With room for a meeting this long there is nothing to warn about.
LONG_MEETING_MIN = 180


def low_space_min(folder: Path) -> int | None:
    """About how many minutes of recording fit, or None when a long meeting does. Rounded down, to
    whole 5 minutes from 10 up. Also None when the free space cannot be read: this only ever warns."""
    try:
        minutes = shutil.disk_usage(folder).free // BYTES_PER_MIN
    except OSError as exc:
        log.warning("free space not read: %s", type(exc).__name__)
        return None
    if minutes >= LONG_MEETING_MIN:
        return None
    return minutes if minutes < 10 else minutes - minutes % 5
