"""Scheduled full backups: the service looks every CHECK_EVERY_S whether one is due and makes it.

Due means that the last full backup that finished, made by hand or by the schedule, is older than the
chosen number of days (backup.is_due). A PC that was off at that time makes the backup at the next look
after the start. While a meeting is recording, or a backup runs, the look is repeated later. When a run is
refused (the drive is unplugged, the disk is full) or fails, the next try waits RETRY_AFTER_S, so a missing
drive does not mean a try every quarter of an hour, unless the settings change meanwhile. A backup that
runs when a recording starts goes on: it only reads, in small steps."""
import logging
import time
from collections.abc import Callable, Hashable
from typing import Literal

log = logging.getLogger(__name__)

# The first look waits a few minutes after the start, so starting the app stays quick.
FIRST_LOOK_AFTER_S = 300.0
CHECK_EVERY_S = 900.0
RETRY_AFTER_S = 6 * 3600.0

Outcome = Literal["off", "not_due", "busy", "done", "refused", "failed"]
_RETRY_LATER: frozenset[str] = frozenset({"refused", "failed"})


class Scheduler:
    def __init__(
        self,
        look_once: Callable[[], Outcome],
        wait: Callable[[float], bool],
        *,
        first_after_s: float | None = None,
        check_every_s: float | None = None,
        retry_after_s: float | None = None,
        monotonic: Callable[[], float] = time.monotonic,
        changed: Callable[[], Hashable] = lambda: None,
    ) -> None:
        """look_once makes a backup when one is due and says what happened. wait sleeps the given
        seconds and returns True when the service is stopping. changed returns the settings a look
        depends on: when they differ from those of a refused look, the wait for a retry ends."""
        self._look_once = look_once
        self._wait = wait
        # Read here, not as defaults, so that tests can shorten them.
        self._first_after_s = FIRST_LOOK_AFTER_S if first_after_s is None else first_after_s
        self._check_every_s = CHECK_EVERY_S if check_every_s is None else check_every_s
        self._retry_after_s = RETRY_AFTER_S if retry_after_s is None else retry_after_s
        self._monotonic = monotonic
        self._changed = changed

    def loop(self) -> None:
        if self._wait(self._first_after_s):
            return
        retry_at: float | None = None
        refused_with: Hashable = None
        while True:
            if retry_at is not None and self._changed() != refused_with:
                retry_at = None
            if retry_at is None or self._monotonic() >= retry_at:
                try:
                    outcome: str = self._look_once()
                except Exception as exc:
                    # One bad look must not end the schedule.
                    log.warning("scheduled backup look failed: %s", type(exc).__name__)
                    outcome = "failed"
                if outcome in _RETRY_LATER:
                    retry_at = self._monotonic() + self._retry_after_s
                    refused_with = self._changed()
                else:
                    retry_at = None
            if self._wait(self._check_every_s):
                return
