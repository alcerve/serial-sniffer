"""Ventana principal de la aplicación: controles de conexión, vista de tramas y barra de estado."""

# Habilita anotaciones de tipo diferidas.
from __future__ import annotations

# csv: escritura de la captura con citado correcto; re: detección de texto hex.
import csv
import re

# Qt (alineaciones/banderas) y QTimer (generación periódica en modo simulación).
from PySide6.QtCore import Qt, QTimer
# QBrush/QColor/QFont para pintar celdas y aplicar la fuente monoespaciada.
from PySide6.QtGui import QBrush, QColor, QFont
# Widgets y layouts usados para construir la interfaz.
from PySide6.QtWidgets import (
    QAbstractItemView,
    QCheckBox,
    QComboBox,
    QFileDialog,
    QGridLayout,
    QGroupBox,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QSpinBox,
    QTableWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

# serial: constantes de paridad; list_ports: enumeración de puertos disponibles.
import serial
from serial.tools import list_ports

# theme: colores/QSS; Frame/format_timestamp: modelo y hora; SerialWorker: hilo serie.
from . import theme
from .frame import Frame, format_timestamp
from .serial_worker import SerialWorker
from .simulator import FrameSimulator

# Valores de configuración ofrecidos en los desplegables.
BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400]  # Baudios seleccionables.
DATA_BITS = [7, 8]  # Bits de datos (7 u 8).
PARITY_OPTIONS = [  # Etiqueta + constante pyserial de paridad.
    ("Ninguna", serial.PARITY_NONE),
    ("Par", serial.PARITY_EVEN),
    ("Impar", serial.PARITY_ODD),
]
STOP_BITS = [1, 2]  # Bits de parada (1 o 2).
FLOW_OPTIONS = [  # Etiqueta + clave de control de flujo (None = sin control).
    ("Ninguno", None),
    ("RTS-CTS", "rtscts"),
    ("XON-XOFF", "xonxoff"),
]
DELIMITER_OPTIONS = [  # Etiqueta + delimitador de trama (None = solo timeout).
    ("Salto de línea (\\n)", "\\n"),
    ("CRLF (\\r\\n)", "\\r\\n"),
    ("Ninguno (solo timeout)", None),
]

SIM_INTERVAL_MS = 200  # Periodo del QTimer de simulación (unas 5 tramas/segundo).
DEFAULT_SILENCE_MS = 50  # Timeout de silencio por defecto (especificación §3).
TABLE_COLUMNS = ["#", "Hora", "Dir", "Longitud", "Hexadecimal", "ASCII"]  # Cabeceras de la tabla.


class MainWindow(QMainWindow):
    """Ventana de nivel superior del Serial Frame Sniffer."""

    def __init__(self) -> None:
        super().__init__()  # Inicializa QMainWindow.
        self.setWindowTitle("Serial Frame Sniffer")  # Título de la ventana (especificación §5).
        self.resize(1160, 720)  # Tamaño inicial de la ventana.

        # Estado en tiempo de ejecución de la aplicación.
        self._worker: SerialWorker | None = None  # Hilo de lectura del puerto (None = sin conexión).
        self._simulator = FrameSimulator()  # Generador de tramas sintéticas.
        self._frames: list[Frame] = []  # Todas las tramas capturadas (alineadas con la tabla).
        self._pending: list[Frame] = []  # Tramas acumuladas mientras la captura está en pausa.
        self._connected = False  # Si el puerto real está abierto.
        self._sim_mode = False  # Si el modo simulación está activo.
        self._paused = False  # Si la captura está en pausa.
        self._frame_count = 0  # Número total de tramas mostradas.
        self._index_counter = 0  # Contador global para el número de orden (#).
        self._bytes_rx = 0  # Bytes totales recibidos (RX).
        self._bytes_tx = 0  # Bytes totales transmitidos (TX).
        self._follow_tail = True  # Si el auto-scroll debe seguir la última fila.
        self._search_text = ""  # Texto actual del campo de búsqueda.

        # Temporizador del modo simulación: genera una trama cada SIM_INTERVAL_MS.
        self._sim_timer = QTimer(self)
        self._sim_timer.setInterval(SIM_INTERVAL_MS)
        self._sim_timer.timeout.connect(self._on_sim_tick)

        # Monta la interfaz y deja el estado inicial coherente.
        self._build_ui()
        self._refresh_ports()
        self._update_connection_controls()
        self._update_status()

    # ------------------------------------------------------------------ Interfaz
    def _build_ui(self) -> None:
        # Construye el layout general de 3 zonas + barra de estado.
        central = QWidget()  # Widget contenedor de toda la ventana.
        self.setCentralWidget(central)
        root = QVBoxLayout(central)  # Layout vertical principal.
        root.setContentsMargins(12, 12, 12, 8)  # Márgenes exteriores.
        root.setSpacing(10)  # Separación entre zonas.

        # Zona superior: configuración de conexión + envío.
        root.addWidget(self._build_connection_box())
        # Zona central (parte alta): filtros de dirección y búsqueda.
        root.addLayout(self._build_filters_bar())
        # Zona central (principal): tabla de tramas, con factor de estiramiento.
        root.addWidget(self._build_table(), stretch=1)
        # Zona inferior: controles de pausa/limpiar/guardar.
        root.addLayout(self._build_bottom_controls())

        # Barra de estado (estado de conexión + contadores) de QMainWindow.
        self._status_conn = QLabel("Desconectado")  # Texto de estado de conexión.
        self._status_rx = QLabel("RX: 0 B")  # Contador de bytes recibidos.
        self._status_tx = QLabel("TX: 0 B")  # Contador de bytes transmitidos.
        self._status_frames = QLabel("Tramas: 0")  # Contador de tramas.
        self.statusBar().addWidget(self._status_conn)  # Estado a la izquierda.
        self.statusBar().addPermanentWidget(self._status_rx)  # Contadores a la derecha.
        self.statusBar().addPermanentWidget(self._status_tx)
        self.statusBar().addPermanentWidget(self._status_frames)

    def _build_connection_box(self) -> QGroupBox:
        # Construye el panel de configuración de la conexión y el campo de envío.
        box = QGroupBox("Conexión serie")  # Panel con título.
        layout = QVBoxLayout(box)  # Layout vertical del panel.
        layout.setSpacing(8)

        grid = QGridLayout()  # Rejilla para los parámetros de conexión.
        grid.setHorizontalSpacing(8)
        grid.setVerticalSpacing(6)

        # Fila 0: puerto / baudios / bits de datos / paridad.
        grid.addWidget(QLabel("Puerto:"), 0, 0)
        self._port_combo = QComboBox()  # Desplegable con los puertos detectados.
        self._port_combo.setMinimumWidth(160)
        grid.addWidget(self._port_combo, 0, 1)
        self._refresh_btn = QPushButton("Refrescar")  # Botón para reenumerar puertos.
        self._refresh_btn.setObjectName("ghost")
        self._refresh_btn.clicked.connect(self._refresh_ports)
        grid.addWidget(self._refresh_btn, 0, 2)

        grid.addWidget(QLabel("Baudios:"), 0, 3)
        self._baud_combo = QComboBox()  # Desplegable de velocidad en baudios.
        for value in BAUD_RATES:
            self._baud_combo.addItem(str(value), value)  # Texto visible + valor real.
        self._baud_combo.setCurrentIndex(BAUD_RATES.index(115200))  # 115200 por defecto.
        grid.addWidget(self._baud_combo, 0, 4)

        grid.addWidget(QLabel("Datos:"), 0, 5)
        self._data_combo = QComboBox()  # Desplegable de bits de datos.
        for value in DATA_BITS:
            self._data_combo.addItem(str(value), value)
        self._data_combo.setCurrentIndex(DATA_BITS.index(8))  # 8 bits por defecto.
        grid.addWidget(self._data_combo, 0, 6)

        grid.addWidget(QLabel("Paridad:"), 0, 7)
        self._parity_combo = QComboBox()  # Desplegable de paridad.
        for label, value in PARITY_OPTIONS:
            self._parity_combo.addItem(label, value)  # La etiqueta visible + constante pyserial.
        grid.addWidget(self._parity_combo, 0, 8)

        # Fila 1: bits de parada / flujo / delimitador / silencio.
        grid.addWidget(QLabel("Stop:"), 1, 0)
        self._stop_combo = QComboBox()  # Desplegable de bits de parada.
        for value in STOP_BITS:
            self._stop_combo.addItem(str(value), value)
        self._stop_combo.setCurrentIndex(STOP_BITS.index(1))  # 1 bit de parada por defecto.
        grid.addWidget(self._stop_combo, 1, 1)

        grid.addWidget(QLabel("Flujo:"), 1, 2)
        self._flow_combo = QComboBox()  # Desplegable de control de flujo.
        for label, value in FLOW_OPTIONS:
            self._flow_combo.addItem(label, value)
        grid.addWidget(self._flow_combo, 1, 3)

        grid.addWidget(QLabel("Delimitador:"), 1, 4)
        self._delimiter_combo = QComboBox()  # Desplegable del delimitador de trama.
        for label, value in DELIMITER_OPTIONS:
            self._delimiter_combo.addItem(label, value)
        grid.addWidget(self._delimiter_combo, 1, 5)

        grid.addWidget(QLabel("Silencio:"), 1, 6)
        self._silence_spin = QSpinBox()  # Caja numérica del timeout de silencio.
        self._silence_spin.setRange(5, 5000)  # Rango válido en milisegundos.
        self._silence_spin.setValue(DEFAULT_SILENCE_MS)  # 50 ms por defecto.
        self._silence_spin.setSuffix(" ms")  # Sufijo visible de la unidad.
        grid.addWidget(self._silence_spin, 1, 7)

        # Fila 2: botón conectar + interruptor de simulación.
        self._connect_btn = QPushButton("Conectar")  # Botón Conectar/Desconectar.
        self._connect_btn.clicked.connect(self._toggle_connection)
        grid.addWidget(self._connect_btn, 2, 0)

        self._sim_check = QCheckBox("Simulación")  # Interruptor del modo demo.
        self._sim_check.setToolTip("Genera tramas TX/RX sintéticas sin hardware")
        self._sim_check.toggled.connect(self._on_sim_toggled)
        grid.addWidget(self._sim_check, 2, 1)

        grid.setColumnStretch(9, 1)  # Empuja el contenido hacia la izquierda.
        layout.addLayout(grid)

        # Fila de envío (TX): etiqueta + campo de texto + botón Enviar.
        send_row = QHBoxLayout()
        send_row.setSpacing(8)
        send_row.addWidget(QLabel("Enviar:"))
        self._send_edit = QLineEdit()  # Campo donde el usuario escribe lo que envía.
        self._send_edit.setPlaceholderText(
            "Texto o bytes hex (p. ej. 01 03 00 00 00 0A C5 CD)"
        )
        self._send_edit.returnPressed.connect(self._send_data)  # Enter también envía.
        send_row.addWidget(self._send_edit, stretch=1)  # El campo ocupa el ancho sobrante.
        self._send_btn = QPushButton("Enviar")  # Botón de transmisión TX.
        self._send_btn.clicked.connect(self._send_data)
        send_row.addWidget(self._send_btn)
        layout.addLayout(send_row)

        return box

    def _build_filters_bar(self) -> QHBoxLayout:
        # Construye la barra de filtros (dirección + búsqueda).
        bar = QHBoxLayout()
        bar.setSpacing(8)
        bar.addWidget(QLabel("Dirección:"))
        self._dir_filter = QComboBox()  # Filtro Todo / Solo TX / Solo RX.
        self._dir_filter.addItem("Todo", None)  # None = no filtra por dirección.
        self._dir_filter.addItem("Solo TX", "TX")
        self._dir_filter.addItem("Solo RX", "RX")
        self._dir_filter.currentIndexChanged.connect(self._on_filter_changed)
        bar.addWidget(self._dir_filter)
        bar.addSpacing(16)  # Separación visual entre filtros.
        bar.addWidget(QLabel("Buscar:"))
        self._search_edit = QLineEdit()  # Campo de búsqueda que resalta coincidencias.
        self._search_edit.setPlaceholderText("Texto o hex (resalta coincidencias)...")
        self._search_edit.textChanged.connect(self._on_search_changed)
        bar.addWidget(self._search_edit, stretch=1)  # El campo ocupa el ancho sobrante.
        return bar

    def _build_table(self) -> QTableWidget:
        # Construye la tabla de tramas y configura columnas y comportamiento.
        self._table = QTableWidget(0, len(TABLE_COLUMNS))  # Sin filas; 6 columnas.
        self._table.setHorizontalHeaderLabels(TABLE_COLUMNS)  # Cabeceras visibles.
        self._table.setEditTriggers(QAbstractItemView.NoEditTriggers)  # Solo lectura.
        self._table.setSelectionBehavior(QAbstractItemView.SelectRows)  # Selección por fila.
        self._table.setSelectionMode(QAbstractItemView.ExtendedSelection)  # Selección múltiple.
        self._table.setAlternatingRowColors(True)  # Colores alternos de fila.
        self._table.verticalHeader().setVisible(False)  # Oculta la cabecera de filas.

        header = self._table.horizontalHeader()
        for col in (0, 1, 2, 3):
            # Columnas cortas (#, Hora, Dir, Longitud) se ajustan al contenido.
            header.setSectionResizeMode(col, QHeaderView.ResizeToContents)
        header.setSectionResizeMode(4, QHeaderView.Stretch)  # Hexadecimal se expande.
        header.setSectionResizeMode(5, QHeaderView.Stretch)  # ASCII se expande.

        # Conecta el scroll para detectar si el usuario se separa del final.
        self._table.verticalScrollBar().valueChanged.connect(self._on_scroll)
        return self._table

    def _build_bottom_controls(self) -> QHBoxLayout:
        # Construye la barra inferior de controles (pausar/limpiar/guardar).
        bar = QHBoxLayout()
        bar.setSpacing(8)
        self._pause_btn = QPushButton("Pausar")  # Botón Pausar/Reanudar.
        self._pause_btn.setObjectName("ghost")
        self._pause_btn.clicked.connect(self._toggle_pause)
        bar.addWidget(self._pause_btn)

        clear_btn = QPushButton("Limpiar")  # Botón para vaciar la vista.
        clear_btn.setObjectName("ghost")
        clear_btn.clicked.connect(self._clear_frames)
        bar.addWidget(clear_btn)

        save_btn = QPushButton("Guardar captura")  # Botón para exportar a CSV/TXT.
        save_btn.setObjectName("ghost")
        save_btn.clicked.connect(self._save_capture)
        bar.addWidget(save_btn)
        bar.addStretch(1)  # Empuja los botones hacia la izquierda.
        return bar

    # ------------------------------------------------------- slots de conexión
    def _refresh_ports(self) -> None:
        # Reenumera los puertos serie y repuebla el desplegable.
        current = self._port_combo.currentData()  # Puerto seleccionado antes de recargar.
        self._port_combo.clear()  # Vacía el desplegable.
        for port in list_ports.comports():  # Itera los puertos detectados por pyserial.
            label = port.device  # Texto base: nombre del dispositivo (p. ej. COM3).
            if port.description:
                label += f"  ({port.description})"  # Añade la descripción si existe.
            self._port_combo.addItem(label, port.device)  # Texto visible + valor (device).
        if self._port_combo.count() == 0:
            self._port_combo.addItem("(sin puertos)", None)  # Marcador si no hay puertos.
        if current is not None:
            idx = self._port_combo.findData(current)  # Busca el puerto previo.
            if idx >= 0:
                self._port_combo.setCurrentIndex(idx)  # Restaura la selección anterior.

    def _toggle_connection(self) -> None:
        # Decide entre conectar o desconectar según el estado actual.
        if self._connected:
            self._disconnect()
        else:
            self._connect()

    def _connect(self) -> None:
        # Abre el puerto serie real con la configuración elegida.
        if self._sim_mode:
            return  # No se conecta un puerto real en modo simulación.
        port = self._port_combo.currentData()  # Puerto seleccionado (None si no hay).
        if not port:
            # Avisa y aborta si no hay puerto elegido.
            QMessageBox.warning(self, "Serial Frame Sniffer", "No hay puerto serie seleccionado.")
            return

        config = {  # Parámetros para serial.Serial.
            "port": port,
            "baudrate": self._baud_combo.currentData(),
            "bytesize": self._data_combo.currentData(),
            "parity": self._parity_combo.currentData(),
            "stopbits": self._stop_combo.currentData(),
        }
        flow = self._flow_combo.currentData()  # Modo de control de flujo elegido.
        config["rtscts"] = flow == "rtscts"  # Activa RTS/CTS solo si se eligió.
        config["xonxoff"] = flow == "xonxoff"  # Activa XON/XOFF solo si se eligió.

        delimiter = self._delimiter_combo.currentData()  # Delimitador de trama.
        silence_ms = self._silence_spin.value()  # Timeout de silencio en ms.

        # Crea el hilo de lectura y conecta sus señales a los slots de la UI.
        self._worker = SerialWorker(config, delimiter, silence_ms, self)
        self._worker.frame_received.connect(self._on_frame_received)  # Trama RX entrante.
        self._worker.frame_sent.connect(self._on_frame_sent)  # Trama TX enviada.
        self._worker.error.connect(self._on_worker_error)  # Errores del hilo.
        self._worker.port_opened.connect(self._on_port_opened)  # Apertura correcta.
        self._worker.port_closed.connect(self._on_port_closed)  # Cierre del puerto.
        self._worker.start()  # Lanza el hilo (llama a SerialWorker.run).

    def _disconnect(self) -> None:
        # Detiene el hilo y cierra el puerto.
        if self._worker is not None:
            self._worker.stop()  # Pide al bucle de lectura que termine.
            self._worker.wait(3000)  # Espera a que el hilo acabe (máx. 3 s).
            self._worker = None  # Libera la referencia al hilo.
        self._set_connected(False)  # Actualiza el estado a desconectado.

    def _on_port_opened(self) -> None:
        # Slot que se ejecuta cuando el puerto se abre correctamente.
        self._set_connected(True)

    def _on_port_closed(self) -> None:
        # Slot que se ejecuta cuando el puerto se cierra.
        self._set_connected(False)

    def _on_worker_error(self, message: str) -> None:
        # Muestra en la barra de estado un error procedente del hilo serie.
        self.statusBar().showMessage(f"Error: {message}", 8000)

    def _set_connected(self, connected: bool) -> None:
        # Actualiza el estado de conexión y los controles dependientes.
        self._connected = connected
        self._connect_btn.setText("Desconectar" if connected else "Conectar")  # Cambia el texto.
        self._update_connection_controls()  # Habilita/deshabilita widgets.
        self._update_status()  # Refresca la barra de estado.

    def _update_connection_controls(self) -> None:
        # Habilita o deshabilita los widgets según el estado actual.
        editable = not self._connected and not self._sim_mode  # Parámetros editables solo si no conectado y no simulando.
        for widget in (  # Widgets de configuración que siguen a 'editable'.
            self._port_combo,
            self._refresh_btn,
            self._baud_combo,
            self._data_combo,
            self._parity_combo,
            self._stop_combo,
            self._flow_combo,
            self._delimiter_combo,
            self._silence_spin,
        ):
            widget.setEnabled(editable)
        self._connect_btn.setEnabled(not self._sim_mode)  # Conectar deshabilitado en simulación.
        self._sim_check.setEnabled(not self._connected)  # Simulación deshabilitada si hay conexión.
        self._send_btn.setEnabled(self._connected or self._sim_mode)  # Enviar requiere conexión o simulación.

    # ------------------------------------------------------- slots de simulación
    def _on_sim_toggled(self, checked: bool) -> None:
        # Activa o desactiva el modo simulación.
        if checked and self._connected:
            # Impide activar simulación mientras hay un puerto real conectado.
            self._sim_check.blockSignals(True)  # Evita reentrada al cambiar el estado.
            self._sim_check.setChecked(False)  # Revierte el interruptor.
            self._sim_check.blockSignals(False)
            return
        self._sim_mode = checked
        if checked:
            if not self._paused:
                self._sim_timer.start()  # Arranca la generación periódica.
        else:
            self._sim_timer.stop()  # Detiene la generación.
        self._update_connection_controls()
        self._update_status()

    def _on_sim_tick(self) -> None:
        # Genera una trama sintética en cada 'tick' del QTimer.
        direction, data = self._simulator.next_frame()  # Siguiente trama (TX o RX).
        self._handle_frame(direction, data)  # La procesa igual que una trama real.

    # --------------------------------------------------------- manejo de tramas
    def _on_frame_received(self, data: bytes) -> None:
        # Slot de trama RX procedente del hilo serie.
        self._handle_frame("RX", data)

    def _on_frame_sent(self, data: bytes) -> None:
        # Slot de trama TX (eco de lo escrito).
        self._handle_frame("TX", data)

    def _handle_frame(self, direction: str, data: bytes) -> None:
        # Punto común de entrada de toda trama (real o simulada).
        self._index_counter += 1  # Asigna el siguiente número de orden.
        frame = Frame(self._index_counter, format_timestamp(), direction, data)  # Crea el objeto Frame.
        if self._paused:
            # En pausa no se muestra: se acumula para no perder datos.
            self._pending.append(frame)
            return
        self._add_frame(frame)  # La añade a la vista y actualiza contadores.

    def _add_frame(self, frame: Frame) -> None:
        # Añade una trama a la lista interna, a la tabla y a los contadores.
        self._frames.append(frame)  # Guarda el Frame (fuente de verdad).
        self._frame_count += 1  # Incrementa el contador de tramas.
        if frame.direction == "RX":
            self._bytes_rx += frame.length  # Acumula bytes RX.
        else:
            self._bytes_tx += frame.length  # Acumula bytes TX.
        self._append_row(frame)  # Inserta la fila en la tabla.
        self._update_status()  # Refresca la barra de estado.

    def _append_row(self, frame: Frame) -> None:
        # Inserta una fila en la tabla y le aplica estilo y filtros.
        row = self._table.rowCount()  # Índice de la nueva fila (al final).
        self._table.insertRow(row)  # Añade la fila vacía.

        items = [  # Celdas de la fila con los valores de la trama.
            QTableWidgetItem(str(frame.index)),  # Columna #.
            QTableWidgetItem(frame.timestamp),  # Columna Hora.
            QTableWidgetItem(frame.direction),  # Columna Dir (TX/RX).
            QTableWidgetItem(str(frame.length)),  # Columna Longitud.
            QTableWidgetItem(frame.hex_str),  # Columna Hexadecimal.
            QTableWidgetItem(frame.ascii_str),  # Columna ASCII.
        ]
        items[0].setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)  # # alineado a la derecha.
        items[3].setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)  # Longitud alineada a la derecha.
        items[2].setTextAlignment(Qt.AlignCenter)  # Dir centrado.

        mono = QFont()  # Fuente monoespaciada para hex y ASCII.
        mono.setFamilies(["Consolas", "Courier New", "monospace"])  # Familias con respaldo.
        mono.setStyleHint(QFont.Monospace)  # Pista de fuente monoespaciada.
        items[4].setFont(mono)  # Aplica la fuente a Hexadecimal.
        items[5].setFont(mono)  # Aplica la fuente a ASCII.

        for col, item in enumerate(items):
            self._table.setItem(row, col, item)  # Coloca cada celda en su columna.

        self._style_row(row, frame)  # Aplica color TX/RX y resaltado de búsqueda.
        self._apply_direction_filter_row(row, frame)  # Oculta la fila si no pasa el filtro.
        if self._follow_tail:
            self._table.scrollToBottom()  # Auto-scroll si el usuario está al final.

    def _style_row(self, row: int, frame: Frame) -> None:
        # Pinta una fila según dirección y estado de la búsqueda.
        is_tx = frame.direction == "TX"  # Dirección de la trama.
        fg = QColor(theme.TX_COLOR if is_tx else theme.RX_COLOR)  # Color de acento (Dir).
        if self._search_text.strip() and self._frame_matches_search(frame):
            bg = QColor(theme.SEARCH_BG)  # Fondo ámbar si coincide con la búsqueda.
        else:
            bg = QColor(theme.TX_BG if is_tx else theme.RX_BG)  # Fondo TX/RX normal.
        for col in range(self._table.columnCount()):
            item = self._table.item(row, col)  # Celda de la fila.
            if item is None:
                continue  # Salta celdas inexistentes.
            if col == 2:
                item.setForeground(QBrush(fg))  # Colorea el texto de la columna Dir.
            item.setBackground(QBrush(bg))  # Aplica el fondo a toda la fila.

    def _frame_matches_search(self, frame: Frame) -> bool:
        # Indica si la trama coincide con el texto de búsqueda (hex o ASCII).
        query = self._search_text.strip().lower()  # Texto de búsqueda normalizado.
        if not query:
            return False  # Sin búsqueda, nada coincide (evita resaltar todo).
        haystack = f"{frame.hex_str} {frame.ascii_str}".lower()  # Texto a inspeccionar.
        return query in haystack  # Coincidencia por subcadena, sin distinguir mayúsculas.

    # ------------------------------------------------------------ filtros
    def _on_filter_changed(self) -> None:
        # Reaplica el filtro de dirección a todas las filas.
        for row in range(self._table.rowCount()):
            self._apply_direction_filter_row(row, self._frames[row])
        if self._follow_tail:
            self._table.scrollToBottom()

    def _apply_direction_filter_row(self, row: int, frame: Frame) -> None:
        # Oculta o muestra una fila según el filtro de dirección.
        wanted = self._dir_filter.currentData()  # Dirección deseada (None/TX/RX).
        visible = wanted is None or frame.direction == wanted  # Visible si coincide.
        self._table.setRowHidden(row, not visible)  # Aplica la visibilidad.

    def _on_search_changed(self, text: str) -> None:
        # Actualiza el texto de búsqueda y repinta el resaltado.
        self._search_text = text
        for row in range(self._table.rowCount()):
            self._style_row(row, self._frames[row])  # Repinta cada fila con el nuevo filtro.

    def _on_scroll(self, value: int) -> None:
        # Detecta si el usuario está en la parte inferior para el auto-scroll.
        scrollbar = self._table.verticalScrollBar()
        self._follow_tail = value >= scrollbar.maximum() - 4  # Sigue la cola si está cerca del final.

    # ------------------------------------------------------------ controles
    def _toggle_pause(self) -> None:
        # Alterna entre pausar y reanudar la captura.
        if self._paused:
            self._resume()
        else:
            self._pause()

    def _pause(self) -> None:
        # Pausa la captura (congela la vista; los datos se acumulan).
        self._paused = True
        if self._sim_mode:
            self._sim_timer.stop()  # Detiene la generación sintética.
        self._pause_btn.setText("Reanudar")  # Cambia el texto del botón.
        self._update_status()

    def _resume(self) -> None:
        # Reanuda la captura y vuelca las tramas acumuladas durante la pausa.
        self._paused = False
        if self._sim_mode:
            self._sim_timer.start()  # Reactiva la generación sintética.
        for frame in self._pending:
            self._add_frame(frame)  # Vuelca las tramas pendientes en orden.
        self._pending.clear()  # Vacía el buffer de pendientes.
        self._pause_btn.setText("Pausar")  # Restaura el texto del botón.
        self._update_status()

    def _clear_frames(self) -> None:
        # Vacía la vista y reinicia todos los contadores.
        self._table.setRowCount(0)  # Elimina todas las filas de la tabla.
        self._frames.clear()  # Vacía la lista interna de tramas.
        self._pending.clear()  # Vacía las tramas pendientes (en pausa).
        self._frame_count = 0  # Reinicia el contador de tramas.
        self._bytes_rx = 0  # Reinicia los bytes RX.
        self._bytes_tx = 0  # Reinicia los bytes TX.
        self._update_status()

    def _save_capture(self) -> None:
        # Exporta la captura a un fichero CSV/TXT elegido por el usuario.
        path, _ = QFileDialog.getSaveFileName(  # Diálogo de destino.
            self,
            "Guardar captura",
            "captura.csv",
            "CSV (*.csv);;Texto (*.txt);;Todos los archivos (*.*)",
        )
        if not path:
            return  # El usuario canceló el diálogo.
        try:
            with open(path, "w", encoding="utf-8", newline="") as handle:
                writer = csv.writer(handle)  # Escritor CSV con citado automático.
                writer.writerow(TABLE_COLUMNS)  # Fila de cabecera.
                for frame in self._frames:
                    writer.writerow(  # Una fila por cada trama capturada.
                        [
                            frame.index,
                            frame.timestamp,
                            frame.direction,
                            frame.length,
                            frame.hex_str,
                            frame.ascii_str,
                        ]
                    )
            self.statusBar().showMessage(f"Captura guardada: {path}", 5000)  # Confirma en la barra.
        except OSError as exc:
            # Avisa si no se pudo escribir el fichero.
            QMessageBox.critical(self, "Serial Frame Sniffer", f"No se pudo guardar: {exc}")

    # ------------------------------------------------------------ envío (TX)
    def _send_data(self) -> None:
        # Procesa el texto del campo Enviar y lo transmite o refleja.
        text = self._send_edit.text().strip()  # Texto sin espacios en los extremos.
        if not text:
            return  # No hay nada que enviar.
        data = self._encode_send_text(text)  # Convierte texto a bytes (texto o hex).
        if data is None:
            # No se pudo interpretar (p. ej. hex con longitud impar).
            QMessageBox.warning(self, "Serial Frame Sniffer", "No se pudo interpretar el texto para enviar.")
            return

        if self._sim_mode:
            self._handle_frame("TX", data)  # En simulación solo se refleja como trama TX.
        elif self._worker is not None and self._connected:
            delimiter = self._delimiter_combo.currentData()  # Delimitador configurado.
            if delimiter:
                data += delimiter.encode("ascii")  # Añade el terminador para el receptor real.
            self._worker.send(data)  # Escribe en el puerto (y emite el eco TX).
        else:
            # No hay ni simulación ni conexión: no se puede enviar.
            QMessageBox.warning(
                self,
                "Serial Frame Sniffer",
                "Conéctese a un puerto o active Simulación antes de enviar.",
            )
            return
        self._send_edit.clear()  # Limpia el campo tras enviar.

    def _encode_send_text(self, text: str) -> bytes | None:
        # Convierte el texto de envío en bytes: hex si es hex, si no UTF-8.
        stripped = text.strip()  # Texto sin espacios en los extremos.
        if not stripped:
            return None  # Texto vacío.
        candidate = stripped[2:] if stripped[:2].lower() == "0x" else stripped  # Quita prefijo '0x'.
        compact = re.sub(r"\s+", "", candidate)  # Elimina espacios para detectar hex.
        if compact and re.fullmatch(r"[0-9a-fA-F]+", compact) and len(compact) % 2 == 0:
            try:
                return bytes.fromhex(compact)  # Es hex: lo convierte a bytes.
            except ValueError:
                return None  # Hex inválido.
        return text.encode("utf-8")  # No es hex: se envía como texto UTF-8.

    # ------------------------------------------------------------ estado
    def _update_status(self) -> None:
        # Refresca el texto de estado y los contadores de la barra inferior.
        if self._sim_mode:
            state = "Simulación activa"  # Estado cuando la simulación está activa.
        elif self._connected:
            port = self._port_combo.currentData() or "?"  # Puerto conectado.
            state = f"Conectado: {port}"
        else:
            state = "Desconectado"  # Estado por defecto.
        if self._paused:
            state += " (pausado)"  # Añade el sufijo de pausa.
        self._status_conn.setText(state)  # Actualiza el texto de conexión.
        self._status_rx.setText(f"RX: {self._bytes_rx} B")  # Actualiza contador RX.
        self._status_tx.setText(f"TX: {self._bytes_tx} B")  # Actualiza contador TX.
        self._status_frames.setText(f"Tramas: {self._frame_count}")  # Actualiza nº de tramas.

    # ------------------------------------------------------------ ciclo de vida
    def closeEvent(self, event) -> None:  # noqa: N802 - sobrescritura de Qt
        # Se ejecuta al cerrar la ventana: detiene el hilo y el temporizador.
        if self._worker is not None:
            self._worker.stop()  # Pide al hilo que termine.
            self._worker.wait(3000)  # Espera su finalización (máx. 3 s).
        self._sim_timer.stop()  # Detiene la generación sintética.
        super().closeEvent(event)  # Propaga el cierre a QMainWindow.
