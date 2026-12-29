"""Lector de puerto serie en segundo plano (pyserial) que emite tramas completas."""

# Habilita anotaciones de tipo diferidas.
from __future__ import annotations

# Medición del tiempo (reloj monótono) para calcular el timeout de silencio.
import time

# QThread ejecuta la lectura fuera del hilo de la UI; Signal comunica eventos a la UI.
from PySide6.QtCore import QThread, Signal

# Acceso al puerto serie real.
import serial


class SerialWorker(QThread):
    """Lee un puerto serie en un hilo en segundo plano y emite tramas completas.

    Una trama se cierra con el delimitador configurado (``\\n`` o ``\\r\\n``) o,
    cuando no hay delimitador, con un timeout de silencio (``silence_ms``).
    """

    # Señales emitidas hacia la UI; se conectan a slots que corren en el hilo principal.
    frame_received = Signal(bytes)  # Datos de una trama RX completa.
    frame_sent = Signal(bytes)      # Datos de una trama TX (eco de lo escrito).
    error = Signal(str)             # Mensaje de error (p. ej. apertura fallida).
    port_opened = Signal()          # El puerto se abrió correctamente.
    port_closed = Signal()          # El puerto se cerró.

    def __init__(
        self,
        config: dict,
        delimiter: str | None,
        silence_ms: int,
        parent=None,
    ) -> None:
        super().__init__(parent)  # Inicializa el QThread base con el objeto padre.
        self._config = config  # Parámetros de serial.Serial (puerto, baudios, ...).
        self._delimiter = delimiter  # "\n", "\r\n" o None.
        self._silence_ms = silence_ms  # Timeout de silencio en milisegundos.
        self._ser: serial.Serial | None = None  # Objeto serial; se crea dentro de run().
        self._running = False  # Bandera para detener el bucle de lectura.
        self._buffer = bytearray()  # Bytes acumulados de la trama en curso.
        self._last_activity = 0.0  # Instante (reloj monótono) del último byte recibido.

    def run(self) -> None:  # noqa: D102 - punto de entrada del QThread
        try:
            # Abre el puerto con un timeout de lectura corto (20 ms) para poder sondeos.
            self._ser = serial.Serial(timeout=0.02, **self._config)
        except Exception as exc:  # noqa: BLE001 - exponer cualquier error de apertura a la UI
            # Si la apertura falla, avisa a la UI y termina sin emitir port_opened.
            self.error.emit(str(exc))
            return

        # Puerto abierto: prepara el estado previo al bucle de lectura.
        self._running = True
        self._buffer.clear()  # Descarta restos de un posible uso anterior.
        self._last_activity = time.monotonic()  # Marca el inicio de la lectura.
        self.port_opened.emit()  # Notifica a la UI que ya está conectado.

        # Delimitador convertido a bytes (o None si solo se usa el timeout de silencio).
        delim = self._delimiter.encode("ascii") if self._delimiter else None
        # Timeout de silencio expresado en segundos.
        silence_s = self._silence_ms / 1000.0

        try:
            # Bucle principal de lectura; se repite mientras no se solicite parar.
            while self._running:
                chunk = self._ser.read(4096)  # Lee hasta 4096 bytes (bloquea 20 ms como máximo).
                if chunk:
                    # Llegaron datos: actualiza la marca de actividad y acumula los bytes.
                    self._last_activity = time.monotonic()
                    self._buffer.extend(chunk)
                    if delim is not None:
                        # Si hay delimitador, extrae del buffer las tramas ya completas.
                        self._split_frames(delim)
                elif self._buffer and (time.monotonic() - self._last_activity) >= silence_s:
                    # Sin datos y con silencio suficiente: cierra la trama pendiente.
                    self._flush()
        except Exception as exc:  # noqa: BLE001 - exponer errores de lectura a la UI
            self.error.emit(str(exc))
        finally:
            # Al salir (parada o error): emite lo que quede y cierra el puerto.
            self._flush()
            if self._ser is not None and self._ser.is_open:
                try:
                    self._ser.close()
                except Exception:  # noqa: BLE001 - ignorar errores al cerrar
                    pass
            self._running = False  # Marca el hilo como detenido.
            self.port_closed.emit()  # Notifica a la UI la desconexión.

    def _split_frames(self, delim: bytes) -> None:
        # Busca el delimitador de forma repetida para partir el buffer en tramas.
        while True:
            idx = self._buffer.find(delim)  # Posición del delimitador (-1 si no aparece).
            if idx < 0:
                return  # No quedan más tramas completas en el buffer.
            payload = bytes(self._buffer[:idx])  # Bytes situados antes del delimitador.
            del self._buffer[: idx + len(delim)]  # Descarta la trama y el delimitador.
            if payload:
                # Emite la trama solo si no está vacía.
                self.frame_received.emit(payload)

    def _flush(self) -> None:
        if self._buffer:
            # Cierra la trama pendiente (modo timeout de silencio) y la emite.
            payload = bytes(self._buffer)
            self._buffer.clear()
            self.frame_received.emit(payload)

    def send(self, data: bytes) -> None:
        """Escribe *data* en el puerto y lo refleja como trama TX."""
        if self._ser is not None and self._ser.is_open:
            try:
                # Escribe los bytes en el puerto (transmisión física TX).
                self._ser.write(data)
            except Exception as exc:  # noqa: BLE001 - exponer errores de escritura
                self.error.emit(str(exc))
                return  # Si falla la escritura, no se refleja la trama TX.
        # Emite el eco TX para que la UI lo muestre como trama saliente.
        self.frame_sent.emit(data)

    def stop(self) -> None:
        """Solicita salir del bucle de lectura y cerrar el puerto."""
        self._running = False  # Hace que el while de run() termine en la siguiente vuelta.
