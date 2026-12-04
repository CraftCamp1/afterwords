"""The devices OpenVINO can run the speech model on, and which one suits this PC."""
import logging
from dataclasses import dataclass
from typing import Any, Literal

log = logging.getLogger(__name__)

Kind = Literal["cpu", "integrated", "discrete", "npu", "other"]
CPU = "CPU"
MAX_NAME_CHARS = 120


@dataclass(frozen=True)
class SpeechDevice:
    id: str
    name: str
    kind: Kind


def detect(core: Any = None) -> list[SpeechDevice]:
    """What OpenVINO finds on this PC; empty when OpenVINO is missing or cannot say."""
    try:
        if core is None:
            import openvino

            core = openvino.Core()
        return [_device(core, str(device)) for device in core.available_devices]
    except Exception as exc:
        log.warning("speech devices not listed: %s", type(exc).__name__)
        return []


def _device(core: Any, device: str) -> SpeechDevice:
    try:
        name = str(core.get_property(device, "FULL_DEVICE_NAME")).strip()[:MAX_NAME_CHARS]
    except Exception:
        name = ""
    return SpeechDevice(device, name or device, _kind(core, device))


def _kind(core: Any, device: str) -> Kind:
    family = device.split(".")[0].upper()
    if family == "CPU":
        return "cpu"
    if family == "NPU":
        return "npu"
    if family != "GPU":
        return "other"
    try:
        kind = str(core.get_property(device, "DEVICE_TYPE")).lower()
    except Exception:
        return "integrated"
    return "discrete" if "discrete" in kind else "integrated"


def recommended(devices: list[SpeechDevice]) -> str:
    """A graphics card first, then the processor's own graphics, then the processor. The NPU is
    never picked: its first load takes minutes."""
    for kind in ("discrete", "integrated"):
        for device in devices:
            if device.kind == kind:
                return device.id
    return CPU
