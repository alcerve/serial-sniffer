"""Modelo de datos de una trama y funciones auxiliares de formateo de bytes."""

# Habilita anotaciones de tipo diferidas.
from __future__ import annotations

# Decoradores para definir el modelo de datos (dataclass) y valores por defecto (field).
from dataclasses import dataclass, field
# Se usa para obtener la marca de tiempo actual de cada trama.
from datetime import datetime


def format_timestamp(dt: datetime | None = None) -> str:
    """Devuelve una cadena ``HH:MM:SS.mmm`` para *dt* (ahora si es None)."""
    if dt is None:
        # Si no se pasa una fecha explícita, se usa el instante actual.
        dt = datetime.now()
    # Formatea HH:MM:SS y añade los milisegundos con ancho fijo de 3 dígitos.
    return f"{dt.strftime('%H:%M:%S.')}{dt.microsecond // 1000:03d}"


def bytes_to_hex(data: bytes) -> str:
    """Formatea los bytes como pares hexadecimales en mayúscula separados por espacios."""
    # Convierte cada byte a 2 dígitos hex (rellenando con 0) y los une con un espacio.
    return " ".join(f"{b:02X}" for b in data)


def bytes_to_ascii(data: bytes) -> str:
    """Representa los bytes como ASCII; los no imprimibles se sustituyen por ``.``."""
    # Conserva el carácter si es imprimible (32..126) y usa '.' en caso contrario.
    return "".join(chr(b) if 32 <= b <= 126 else "." for b in data)


@dataclass
class Frame:
    """Una trama serie capturada que viaja en una dirección (TX o RX)."""

    index: int  # Número de orden de la trama en la captura.
    timestamp: str  # Hora de captura en formato HH:MM:SS.mmm.
    direction: str  # "TX" o "RX".
    data: bytes = field(default_factory=bytes)  # Bytes de la trama (vacío por defecto).

    @property
    def length(self) -> int:
        # Longitud de la trama en bytes.
        return len(self.data)

    @property
    def hex_str(self) -> str:
        # Representación hexadecimal de la trama (para la columna Hexadecimal).
        return bytes_to_hex(self.data)

    @property
    def ascii_str(self) -> str:
        # Representación ASCII de la trama (para la columna ASCII).
        return bytes_to_ascii(self.data)
