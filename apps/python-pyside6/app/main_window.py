"""Main application window: connection controls, frame view and status bar."""

from __future__ import annotations

import csv
import re

from PySide6.QtCore import Qt, QTimer
from PySide6.QtGui import QBrush, QColor, QFont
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

import serial
from serial.tools import list_ports

from . import theme
from .frame import Frame, format_timestamp
from .serial_worker import SerialWorker
from .simulator import FrameSimulator

BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400]
DATA_BITS = [7, 8]
PARITY_OPTIONS = [
    ("Ninguna", serial.PARITY_NONE),
    ("Par", serial.PARITY_EVEN),
    ("Impar", serial.PARITY_ODD),
]
STOP_BITS = [1, 2]
FLOW_OPTIONS = [
    ("Ninguno", None),
    ("RTS-CTS", "rtscts"),
    ("XON-XOFF", "xonxoff"),
]
DELIMITER_OPTIONS = [
    ("Salto de línea (\\n)", "\\n"),
    ("CRLF (\\r\\n)", "\\r\\n"),
    ("Ninguno (solo timeout)", None),
]

SIM_INTERVAL_MS = 200
DEFAULT_SILENCE_MS = 50
TABLE_COLUMNS = ["#", "Hora", "Dir", "Longitud", "Hexadecimal", "ASCII"]


class MainWindow(QMainWindow):
    """Top-level window of the Serial Frame Sniffer."""

    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("Serial Frame Sniffer")
        self.resize(1160, 720)

        # Runtime state
        self._worker: SerialWorker | None = None
        self._simulator = FrameSimulator()
        self._frames: list[Frame] = []
        self._pending: list[Frame] = []
        self._connected = False
        self._sim_mode = False
        self._paused = False
        self._frame_count = 0
        self._index_counter = 0
        self._bytes_rx = 0
        self._bytes_tx = 0
        self._follow_tail = True
        self._search_text = ""

        self._sim_timer = QTimer(self)
        self._sim_timer.setInterval(SIM_INTERVAL_MS)
        self._sim_timer.timeout.connect(self._on_sim_tick)

        self._build_ui()
        self._refresh_ports()
        self._update_connection_controls()
        self._update_status()

    # ------------------------------------------------------------------ UI
    def _build_ui(self) -> None:
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(12, 12, 12, 8)
        root.setSpacing(10)

        root.addWidget(self._build_connection_box())
        root.addLayout(self._build_filters_bar())
        root.addWidget(self._build_table(), stretch=1)
        root.addLayout(self._build_bottom_controls())

        # Status bar (connection state + counters)
        self._status_conn = QLabel("Desconectado")
        self._status_rx = QLabel("RX: 0 B")
        self._status_tx = QLabel("TX: 0 B")
        self._status_frames = QLabel("Tramas: 0")
        self.statusBar().addWidget(self._status_conn)
        self.statusBar().addPermanentWidget(self._status_rx)
        self.statusBar().addPermanentWidget(self._status_tx)
        self.statusBar().addPermanentWidget(self._status_frames)

    def _build_connection_box(self) -> QGroupBox:
        box = QGroupBox("Conexión serie")
        layout = QVBoxLayout(box)
        layout.setSpacing(8)

        grid = QGridLayout()
        grid.setHorizontalSpacing(8)
        grid.setVerticalSpacing(6)

        # Row 0: port / baud / data bits / parity
        grid.addWidget(QLabel("Puerto:"), 0, 0)
        self._port_combo = QComboBox()
        self._port_combo.setMinimumWidth(160)
        grid.addWidget(self._port_combo, 0, 1)
        self._refresh_btn = QPushButton("Refrescar")
        self._refresh_btn.setObjectName("ghost")
        self._refresh_btn.clicked.connect(self._refresh_ports)
        grid.addWidget(self._refresh_btn, 0, 2)

        grid.addWidget(QLabel("Baudios:"), 0, 3)
        self._baud_combo = QComboBox()
        for value in BAUD_RATES:
            self._baud_combo.addItem(str(value), value)
        self._baud_combo.setCurrentIndex(BAUD_RATES.index(115200))
        grid.addWidget(self._baud_combo, 0, 4)

        grid.addWidget(QLabel("Datos:"), 0, 5)
        self._data_combo = QComboBox()
        for value in DATA_BITS:
            self._data_combo.addItem(str(value), value)
        self._data_combo.setCurrentIndex(DATA_BITS.index(8))
        grid.addWidget(self._data_combo, 0, 6)

        grid.addWidget(QLabel("Paridad:"), 0, 7)
        self._parity_combo = QComboBox()
        for label, value in PARITY_OPTIONS:
            self._parity_combo.addItem(label, value)
        grid.addWidget(self._parity_combo, 0, 8)

        # Row 1: stop bits / flow / delimiter / silence
        grid.addWidget(QLabel("Stop:"), 1, 0)
        self._stop_combo = QComboBox()
        for value in STOP_BITS:
            self._stop_combo.addItem(str(value), value)
        self._stop_combo.setCurrentIndex(STOP_BITS.index(1))
        grid.addWidget(self._stop_combo, 1, 1)

        grid.addWidget(QLabel("Flujo:"), 1, 2)
        self._flow_combo = QComboBox()
        for label, value in FLOW_OPTIONS:
            self._flow_combo.addItem(label, value)
        grid.addWidget(self._flow_combo, 1, 3)

        grid.addWidget(QLabel("Delimitador:"), 1, 4)
        self._delimiter_combo = QComboBox()
        for label, value in DELIMITER_OPTIONS:
            self._delimiter_combo.addItem(label, value)
        grid.addWidget(self._delimiter_combo, 1, 5)

        grid.addWidget(QLabel("Silencio:"), 1, 6)
        self._silence_spin = QSpinBox()
        self._silence_spin.setRange(5, 5000)
        self._silence_spin.setValue(DEFAULT_SILENCE_MS)
        self._silence_spin.setSuffix(" ms")
        grid.addWidget(self._silence_spin, 1, 7)

        # Row 2: connect button + simulation switch
        self._connect_btn = QPushButton("Conectar")
        self._connect_btn.clicked.connect(self._toggle_connection)
        grid.addWidget(self._connect_btn, 2, 0)

        self._sim_check = QCheckBox("Simulación")
        self._sim_check.setToolTip("Genera tramas TX/RX sintéticas sin hardware")
        self._sim_check.toggled.connect(self._on_sim_toggled)
        grid.addWidget(self._sim_check, 2, 1)

        grid.setColumnStretch(9, 1)
        layout.addLayout(grid)

        # Send (TX) row
        send_row = QHBoxLayout()
        send_row.setSpacing(8)
        send_row.addWidget(QLabel("Enviar:"))
        self._send_edit = QLineEdit()
        self._send_edit.setPlaceholderText(
            "Texto o bytes hex (p. ej. 01 03 00 00 00 0A C5 CD)"
        )
        self._send_edit.returnPressed.connect(self._send_data)
        send_row.addWidget(self._send_edit, stretch=1)
        self._send_btn = QPushButton("Enviar")
        self._send_btn.clicked.connect(self._send_data)
        send_row.addWidget(self._send_btn)
        layout.addLayout(send_row)

        return box

    def _build_filters_bar(self) -> QHBoxLayout:
        bar = QHBoxLayout()
        bar.setSpacing(8)
        bar.addWidget(QLabel("Dirección:"))
        self._dir_filter = QComboBox()
        self._dir_filter.addItem("Todo", None)
        self._dir_filter.addItem("Solo TX", "TX")
        self._dir_filter.addItem("Solo RX", "RX")
        self._dir_filter.currentIndexChanged.connect(self._on_filter_changed)
        bar.addWidget(self._dir_filter)
        bar.addSpacing(16)
        bar.addWidget(QLabel("Buscar:"))
        self._search_edit = QLineEdit()
        self._search_edit.setPlaceholderText("Texto o hex (resalta coincidencias)...")
        self._search_edit.textChanged.connect(self._on_search_changed)
        bar.addWidget(self._search_edit, stretch=1)
        return bar

    def _build_table(self) -> QTableWidget:
        self._table = QTableWidget(0, len(TABLE_COLUMNS))
        self._table.setHorizontalHeaderLabels(TABLE_COLUMNS)
        self._table.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self._table.setSelectionBehavior(QAbstractItemView.SelectRows)
        self._table.setSelectionMode(QAbstractItemView.ExtendedSelection)
        self._table.setAlternatingRowColors(True)
        self._table.verticalHeader().setVisible(False)

        header = self._table.horizontalHeader()
        for col in (0, 1, 2, 3):
            header.setSectionResizeMode(col, QHeaderView.ResizeToContents)
        header.setSectionResizeMode(4, QHeaderView.Stretch)
        header.setSectionResizeMode(5, QHeaderView.Stretch)

        self._table.verticalScrollBar().valueChanged.connect(self._on_scroll)
        return self._table

    def _build_bottom_controls(self) -> QHBoxLayout:
        bar = QHBoxLayout()
        bar.setSpacing(8)
        self._pause_btn = QPushButton("Pausar")
        self._pause_btn.setObjectName("ghost")
        self._pause_btn.clicked.connect(self._toggle_pause)
        bar.addWidget(self._pause_btn)

        clear_btn = QPushButton("Limpiar")
        clear_btn.setObjectName("ghost")
        clear_btn.clicked.connect(self._clear_frames)
        bar.addWidget(clear_btn)

        save_btn = QPushButton("Guardar captura")
        save_btn.setObjectName("ghost")
        save_btn.clicked.connect(self._save_capture)
        bar.addWidget(save_btn)
        bar.addStretch(1)
        return bar

    # ------------------------------------------------------- connection slots
    def _refresh_ports(self) -> None:
        current = self._port_combo.currentData()
        self._port_combo.clear()
        for port in list_ports.comports():
            label = port.device
            if port.description:
                label += f"  ({port.description})"
            self._port_combo.addItem(label, port.device)
        if self._port_combo.count() == 0:
            self._port_combo.addItem("(sin puertos)", None)
        if current is not None:
            idx = self._port_combo.findData(current)
            if idx >= 0:
                self._port_combo.setCurrentIndex(idx)

    def _toggle_connection(self) -> None:
        if self._connected:
            self._disconnect()
        else:
            self._connect()

    def _connect(self) -> None:
        if self._sim_mode:
            return
        port = self._port_combo.currentData()
        if not port:
            QMessageBox.warning(self, "Serial Frame Sniffer", "No hay puerto serie seleccionado.")
            return

        config = {
            "port": port,
            "baudrate": self._baud_combo.currentData(),
            "bytesize": self._data_combo.currentData(),
            "parity": self._parity_combo.currentData(),
            "stopbits": self._stop_combo.currentData(),
        }
        flow = self._flow_combo.currentData()
        config["rtscts"] = flow == "rtscts"
        config["xonxoff"] = flow == "xonxoff"

        delimiter = self._delimiter_combo.currentData()
        silence_ms = self._silence_spin.value()

        self._worker = SerialWorker(config, delimiter, silence_ms, self)
        self._worker.frame_received.connect(self._on_frame_received)
        self._worker.frame_sent.connect(self._on_frame_sent)
        self._worker.error.connect(self._on_worker_error)
        self._worker.port_opened.connect(self._on_port_opened)
        self._worker.port_closed.connect(self._on_port_closed)
        self._worker.start()

    def _disconnect(self) -> None:
        if self._worker is not None:
            self._worker.stop()
            self._worker.wait(3000)
            self._worker = None
        self._set_connected(False)

    def _on_port_opened(self) -> None:
        self._set_connected(True)

    def _on_port_closed(self) -> None:
        self._set_connected(False)

    def _on_worker_error(self, message: str) -> None:
        self.statusBar().showMessage(f"Error: {message}", 8000)

    def _set_connected(self, connected: bool) -> None:
        self._connected = connected
        self._connect_btn.setText("Desconectar" if connected else "Conectar")
        self._update_connection_controls()
        self._update_status()

    def _update_connection_controls(self) -> None:
        editable = not self._connected and not self._sim_mode
        for widget in (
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
        self._connect_btn.setEnabled(not self._sim_mode)
        self._sim_check.setEnabled(not self._connected)
        self._send_btn.setEnabled(self._connected or self._sim_mode)

    # ------------------------------------------------------- simulation slots
    def _on_sim_toggled(self, checked: bool) -> None:
        if checked and self._connected:
            self._sim_check.blockSignals(True)
            self._sim_check.setChecked(False)
            self._sim_check.blockSignals(False)
            return
        self._sim_mode = checked
        if checked:
            if not self._paused:
                self._sim_timer.start()
        else:
            self._sim_timer.stop()
        self._update_connection_controls()
        self._update_status()

    def _on_sim_tick(self) -> None:
        direction, data = self._simulator.next_frame()
        self._handle_frame(direction, data)

    # --------------------------------------------------------- frame handling
    def _on_frame_received(self, data: bytes) -> None:
        self._handle_frame("RX", data)

    def _on_frame_sent(self, data: bytes) -> None:
        self._handle_frame("TX", data)

    def _handle_frame(self, direction: str, data: bytes) -> None:
        self._index_counter += 1
        frame = Frame(self._index_counter, format_timestamp(), direction, data)
        if self._paused:
            self._pending.append(frame)
            return
        self._add_frame(frame)

    def _add_frame(self, frame: Frame) -> None:
        self._frames.append(frame)
        self._frame_count += 1
        if frame.direction == "RX":
            self._bytes_rx += frame.length
        else:
            self._bytes_tx += frame.length
        self._append_row(frame)
        self._update_status()

    def _append_row(self, frame: Frame) -> None:
        row = self._table.rowCount()
        self._table.insertRow(row)

        items = [
            QTableWidgetItem(str(frame.index)),
            QTableWidgetItem(frame.timestamp),
            QTableWidgetItem(frame.direction),
            QTableWidgetItem(str(frame.length)),
            QTableWidgetItem(frame.hex_str),
            QTableWidgetItem(frame.ascii_str),
        ]
        items[0].setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)
        items[3].setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)
        items[2].setTextAlignment(Qt.AlignCenter)

        mono = QFont()
        mono.setFamilies(["Consolas", "Courier New", "monospace"])
        mono.setStyleHint(QFont.Monospace)
        items[4].setFont(mono)
        items[5].setFont(mono)

        for col, item in enumerate(items):
            self._table.setItem(row, col, item)

        self._style_row(row, frame)
        self._apply_direction_filter_row(row, frame)
        if self._follow_tail:
            self._table.scrollToBottom()

    def _style_row(self, row: int, frame: Frame) -> None:
        is_tx = frame.direction == "TX"
        fg = QColor(theme.TX_COLOR if is_tx else theme.RX_COLOR)
        if self._search_text.strip() and self._frame_matches_search(frame):
            bg = QColor(theme.SEARCH_BG)
        else:
            bg = QColor(theme.TX_BG if is_tx else theme.RX_BG)
        for col in range(self._table.columnCount()):
            item = self._table.item(row, col)
            if item is None:
                continue
            if col == 2:
                item.setForeground(QBrush(fg))
            item.setBackground(QBrush(bg))

    def _frame_matches_search(self, frame: Frame) -> bool:
        query = self._search_text.strip().lower()
        if not query:
            return False
        haystack = f"{frame.hex_str} {frame.ascii_str}".lower()
        return query in haystack

    # ------------------------------------------------------------ filters
    def _on_filter_changed(self) -> None:
        for row in range(self._table.rowCount()):
            self._apply_direction_filter_row(row, self._frames[row])
        if self._follow_tail:
            self._table.scrollToBottom()

    def _apply_direction_filter_row(self, row: int, frame: Frame) -> None:
        wanted = self._dir_filter.currentData()
        visible = wanted is None or frame.direction == wanted
        self._table.setRowHidden(row, not visible)

    def _on_search_changed(self, text: str) -> None:
        self._search_text = text
        for row in range(self._table.rowCount()):
            self._style_row(row, self._frames[row])

    def _on_scroll(self, value: int) -> None:
        scrollbar = self._table.verticalScrollBar()
        self._follow_tail = value >= scrollbar.maximum() - 4

    # ------------------------------------------------------------ controls
    def _toggle_pause(self) -> None:
        if self._paused:
            self._resume()
        else:
            self._pause()

    def _pause(self) -> None:
        self._paused = True
        if self._sim_mode:
            self._sim_timer.stop()
        self._pause_btn.setText("Reanudar")
        self._update_status()

    def _resume(self) -> None:
        self._paused = False
        if self._sim_mode:
            self._sim_timer.start()
        for frame in self._pending:
            self._add_frame(frame)
        self._pending.clear()
        self._pause_btn.setText("Pausar")
        self._update_status()

    def _clear_frames(self) -> None:
        self._table.setRowCount(0)
        self._frames.clear()
        self._pending.clear()
        self._frame_count = 0
        self._bytes_rx = 0
        self._bytes_tx = 0
        self._update_status()

    def _save_capture(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self,
            "Guardar captura",
            "captura.csv",
            "CSV (*.csv);;Texto (*.txt);;Todos los archivos (*.*)",
        )
        if not path:
            return
        try:
            with open(path, "w", encoding="utf-8", newline="") as handle:
                writer = csv.writer(handle)
                writer.writerow(TABLE_COLUMNS)
                for frame in self._frames:
                    writer.writerow(
                        [
                            frame.index,
                            frame.timestamp,
                            frame.direction,
                            frame.length,
                            frame.hex_str,
                            frame.ascii_str,
                        ]
                    )
            self.statusBar().showMessage(f"Captura guardada: {path}", 5000)
        except OSError as exc:
            QMessageBox.critical(self, "Serial Frame Sniffer", f"No se pudo guardar: {exc}")

    # ------------------------------------------------------------ send (TX)
    def _send_data(self) -> None:
        text = self._send_edit.text().strip()
        if not text:
            return
        data = self._encode_send_text(text)
        if data is None:
            QMessageBox.warning(self, "Serial Frame Sniffer", "No se pudo interpretar el texto para enviar.")
            return

        if self._sim_mode:
            self._handle_frame("TX", data)
        elif self._worker is not None and self._connected:
            delimiter = self._delimiter_combo.currentData()
            if delimiter:
                data += delimiter.encode("ascii")
            self._worker.send(data)
        else:
            QMessageBox.warning(
                self,
                "Serial Frame Sniffer",
                "Conéctese a un puerto o active Simulación antes de enviar.",
            )
            return
        self._send_edit.clear()

    def _encode_send_text(self, text: str) -> bytes | None:
        stripped = text.strip()
        if not stripped:
            return None
        candidate = stripped[2:] if stripped[:2].lower() == "0x" else stripped
        compact = re.sub(r"\s+", "", candidate)
        if compact and re.fullmatch(r"[0-9a-fA-F]+", compact) and len(compact) % 2 == 0:
            try:
                return bytes.fromhex(compact)
            except ValueError:
                return None
        return text.encode("utf-8")

    # ------------------------------------------------------------ status
    def _update_status(self) -> None:
        if self._sim_mode:
            state = "Simulación activa"
        elif self._connected:
            port = self._port_combo.currentData() or "?"
            state = f"Conectado: {port}"
        else:
            state = "Desconectado"
        if self._paused:
            state += " (pausado)"
        self._status_conn.setText(state)
        self._status_rx.setText(f"RX: {self._bytes_rx} B")
        self._status_tx.setText(f"TX: {self._bytes_tx} B")
        self._status_frames.setText(f"Tramas: {self._frame_count}")

    # ------------------------------------------------------------ lifecycle
    def closeEvent(self, event) -> None:  # noqa: N802 - Qt override
        if self._worker is not None:
            self._worker.stop()
            self._worker.wait(3000)
        self._sim_timer.stop()
        super().closeEvent(event)
