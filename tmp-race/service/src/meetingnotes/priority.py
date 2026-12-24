import logging
import sys

log = logging.getLogger(__name__)

# winbase.h process priority classes
NORMAL_PRIORITY_CLASS = 0x00000020
BELOW_NORMAL_PRIORITY_CLASS = 0x00004000


def set_low_priority(low: bool) -> None:
    if sys.platform != "win32":
        return
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    kernel32.SetPriorityClass.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    kernel32.SetPriorityClass.restype = wintypes.BOOL
    priority_class = BELOW_NORMAL_PRIORITY_CLASS if low else NORMAL_PRIORITY_CLASS
    if not kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), priority_class):
        log.warning("SetPriorityClass failed: error %d", ctypes.get_last_error())
