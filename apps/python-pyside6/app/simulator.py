"""Generador de tramas sintéticas para el modo demo/simulación (sin hardware)."""

# Habilita anotaciones de tipo diferidas.
from __future__ import annotations

# Generador de números aleatorios para elegir tramas del catálogo.
import random


class FrameSimulator:
    """Produce tramas Modbus/RTU y NMEA realistas, alternando TX y RX."""

    # Peticiones maestras Modbus RTU (lo que la aplicación "transmite").
    TX_POOL = [
        bytes.fromhex("01 03 00 00 00 0A C5 CD"),  # leer registros de retención
        bytes.fromhex("01 06 00 01 00 03 98 0B"),  # escribir un registro
        bytes.fromhex("01 01 00 00 00 08 3D CC"),  # leer bobinas
    ]

    # Respuestas esclavas Modbus RTU + sentencias NMEA (lo que el dispositivo "envía").
    RX_POOL = [
        bytes.fromhex("01 03 02 00 64 B8 53"),  # respuesta de registro de retención
        bytes.fromhex("01 06 00 01 00 03 98 0B"),  # eco de escritura
        bytes.fromhex("01 01 01 00 51 88"),  # respuesta de estado de bobinas
        b"$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47\r\n",
        b"$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A\r\n",
        b"$GPGSV,2,1,08,01,40,083,46,02,17,308,41,12,07,344,39,14,22,228,45*75\r\n",
    ]

    def __init__(self, seed: int | None = None) -> None:
        # Generador aleatorio propio; acepta una semilla para resultados reproducibles.
        self._rng = random.Random(seed)
        # Alterna el turno TX/RX; empieza en False para que la primera trama sea TX.
        self._tx_turn = False

    def next_frame(self) -> tuple[str, bytes]:
        """Devuelve la siguiente trama sintética como ``(dirección, datos)``."""
        # Invierte el turno en cada llamada para alternar TX y RX.
        self._tx_turn = not self._tx_turn
        if self._tx_turn:
            # En turno TX devuelve una petición Modbus elegida al azar.
            return "TX", self._rng.choice(self.TX_POOL)
        # En turno RX devuelve una respuesta Modbus o una sentencia NMEA al azar.
        return "RX", self._rng.choice(self.RX_POOL)
