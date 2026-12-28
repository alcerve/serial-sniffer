"""Frame data model and byte-formatting helpers."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


def format_timestamp(dt: datetime | None = None) -> str:
    """Return a ``HH:MM:SS.mmm`` string for *dt* (now by default)."""
    if dt is None:
        dt = datetime.now()
    return f"{dt.strftime('%H:%M:%S.')}{dt.microsecond // 1000:03d}"


def bytes_to_hex(data: bytes) -> str:
    """Format bytes as space-separated uppercase hex pairs."""
    return " ".join(f"{b:02X}" for b in data)


def bytes_to_ascii(data: bytes) -> str:
    """Render bytes as ASCII, replacing non-printable bytes with ``.``."""
    return "".join(chr(b) if 32 <= b <= 126 else "." for b in data)


@dataclass
class Frame:
    """A captured serial frame travelling in one direction (TX or RX)."""

    index: int
    timestamp: str
    direction: str  # "TX" or "RX"
    data: bytes = field(default_factory=bytes)

    @property
    def length(self) -> int:
        return len(self.data)

    @property
    def hex_str(self) -> str:
        return bytes_to_hex(self.data)

    @property
    def ascii_str(self) -> str:
        return bytes_to_ascii(self.data)
