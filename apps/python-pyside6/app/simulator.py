"""Synthetic frame generator for demo/simulation mode (no hardware needed)."""

from __future__ import annotations

import random


class FrameSimulator:
    """Produces realistic Modbus/RTU and NMEA frames, alternating TX and RX."""

    # Modbus RTU master requests (what the app "transmits").
    TX_POOL = [
        bytes.fromhex("01 03 00 00 00 0A C5 CD"),  # read holding registers
        bytes.fromhex("01 06 00 01 00 03 98 0B"),  # write single register
        bytes.fromhex("01 01 00 00 00 08 3D CC"),  # read coils
    ]

    # Modbus RTU slave responses + NMEA sentences (what the device "sends").
    RX_POOL = [
        bytes.fromhex("01 03 02 00 64 B8 53"),  # holding register response
        bytes.fromhex("01 06 00 01 00 03 98 0B"),  # write echo
        bytes.fromhex("01 01 01 00 51 88"),  # coil status response
        b"$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47\r\n",
        b"$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A\r\n",
        b"$GPGSV,2,1,08,01,40,083,46,02,17,308,41,12,07,344,39,14,22,228,45*75\r\n",
    ]

    def __init__(self, seed: int | None = None) -> None:
        self._rng = random.Random(seed)
        self._tx_turn = False

    def next_frame(self) -> tuple[str, bytes]:
        """Return the next synthetic frame as ``(direction, data)``."""
        self._tx_turn = not self._tx_turn
        if self._tx_turn:
            return "TX", self._rng.choice(self.TX_POOL)
        return "RX", self._rng.choice(self.RX_POOL)
