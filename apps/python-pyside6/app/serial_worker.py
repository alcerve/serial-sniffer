"""Background serial port reader (pyserial) that emits complete frames."""

from __future__ import annotations

import time

from PySide6.QtCore import QThread, Signal

import serial


class SerialWorker(QThread):
    """Reads a serial port in a background thread and emits complete frames.

    A frame is closed by the configured delimiter (``\\n`` or ``\\r\\n``) or,
    when no delimiter is selected, by a silence timeout (``silence_ms``).
    """

    frame_received = Signal(bytes)  # RX frame payload
    frame_sent = Signal(bytes)      # TX frame payload (echo of what was written)
    error = Signal(str)
    port_opened = Signal()
    port_closed = Signal()

    def __init__(
        self,
        config: dict,
        delimiter: str | None,
        silence_ms: int,
        parent=None,
    ) -> None:
        super().__init__(parent)
        self._config = config
        self._delimiter = delimiter  # "\n", "\r\n" or None
        self._silence_ms = silence_ms
        self._ser: serial.Serial | None = None
        self._running = False
        self._buffer = bytearray()
        self._last_activity = 0.0

    def run(self) -> None:  # noqa: D102 - QThread entry point
        try:
            self._ser = serial.Serial(timeout=0.02, **self._config)
        except Exception as exc:  # noqa: BLE001 - surface any open error to the UI
            self.error.emit(str(exc))
            return

        self._running = True
        self._buffer.clear()
        self._last_activity = time.monotonic()
        self.port_opened.emit()

        delim = self._delimiter.encode("ascii") if self._delimiter else None
        silence_s = self._silence_ms / 1000.0

        try:
            while self._running:
                chunk = self._ser.read(4096)
                if chunk:
                    self._last_activity = time.monotonic()
                    self._buffer.extend(chunk)
                    if delim is not None:
                        self._split_frames(delim)
                elif self._buffer and (time.monotonic() - self._last_activity) >= silence_s:
                    self._flush()
        except Exception as exc:  # noqa: BLE001
            self.error.emit(str(exc))
        finally:
            self._flush()
            if self._ser is not None and self._ser.is_open:
                try:
                    self._ser.close()
                except Exception:  # noqa: BLE001
                    pass
            self._running = False
            self.port_closed.emit()

    def _split_frames(self, delim: bytes) -> None:
        while True:
            idx = self._buffer.find(delim)
            if idx < 0:
                return
            payload = bytes(self._buffer[:idx])
            del self._buffer[: idx + len(delim)]
            if payload:
                self.frame_received.emit(payload)

    def _flush(self) -> None:
        if self._buffer:
            payload = bytes(self._buffer)
            self._buffer.clear()
            self.frame_received.emit(payload)

    def send(self, data: bytes) -> None:
        """Write *data* to the port and echo it as a TX frame."""
        if self._ser is not None and self._ser.is_open:
            try:
                self._ser.write(data)
            except Exception as exc:  # noqa: BLE001
                self.error.emit(str(exc))
                return
        self.frame_sent.emit(data)

    def stop(self) -> None:
        """Request the read loop to exit and the port to close."""
        self._running = False
