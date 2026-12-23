from dataclasses import dataclass


@dataclass(frozen=True)
class DeviceList:
    """Names for the settings screen: microphones, and outputs whose sound can be captured."""

    mic: list[str]
    system: list[str]
