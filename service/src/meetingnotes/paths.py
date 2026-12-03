"""Small path checks shared by the backup and the code folders."""
import os
import stat
from pathlib import Path


def is_link(path: str | Path) -> bool:
    """A symlink or a junction. os.path.isjunction is new in 3.12; before that a junction looks like a
    plain folder, so the reparse tag is read instead."""
    try:
        info = os.lstat(path)
    except OSError:
        return False
    if stat.S_ISLNK(info.st_mode):
        return True
    return getattr(info, "st_reparse_tag", 0) == stat.IO_REPARSE_TAG_MOUNT_POINT


def within(path_key: str, folder_key: str) -> bool:
    """Strictly inside; both are normcased real paths."""
    return path_key.startswith(folder_key.rstrip(os.sep) + os.sep)
