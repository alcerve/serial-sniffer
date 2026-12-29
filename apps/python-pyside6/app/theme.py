"""Tema oscuro (QSS) y colores de acento de la aplicación."""

# Habilita anotaciones de tipo diferidas.
from __future__ import annotations

# Colores de dirección (TX en verde / RX en azul) y fondos de fila suaves.
TX_COLOR = "#4ec9b0"  # Color del texto/acento de las tramas TX (verde azulado).
RX_COLOR = "#61afef"  # Color del texto/acento de las tramas RX (azul).
TX_BG = "#1c2b25"     # Fondo sutil de fila para tramas TX (tinte verde).
RX_BG = "#1b2733"     # Fondo sutil de fila para tramas RX (tinte azul).
SEARCH_BG = "#5a3a1e"  # Fondo de resaltado de las coincidencias de búsqueda (ámbar).

# Familias de fuente monoespaciada (referencia; la fuente real se aplica en main_window.py).
MONO_FONT_FAMILIES = "Consolas, 'Courier New', monospace"


# Hoja de estilos QSS con el tema oscuro completo, aplicada a QApplication en main.py.
#
# El literal se conserva EXACTAMENTE como está (sin comentarios dentro), para no alterar
# el valor de la cadena. Por secciones, estiliza:
#   - Widgets base (fondo #1e1e1e, tipografía y color de texto globales).
#   - QGroupBox (paneles de configuración con título azulado).
#   - QLabel (etiquetas transparentes).
#   - QPushButton (botón primario azul + variantes #danger y #ghost).
#   - QComboBox / QSpinBox (desplegables y cajas numéricas).
#   - QLineEdit (campos de texto con foco resaltado).
#   - QCheckBox (casillas de verificación).
#   - QTableWidget y QHeaderView (tabla de tramas y sus cabeceras).
#   - QScrollBar (barras de desplazamiento vertical/horizontal).
#   - QStatusBar (barra de estado inferior).
#   - QToolTip (información emergente).
DARK_QSS = """
QWidget {
    background-color: #1e1e1e;
    color: #d4d4d4;
    font-family: 'Segoe UI', 'Segoe UI Variable', sans-serif;
    font-size: 13px;
}

QMainWindow, QDialog {
    background-color: #1e1e1e;
}

QGroupBox {
    border: 1px solid #333333;
    border-radius: 6px;
    margin-top: 12px;
    padding: 10px 8px 8px 8px;
    background-color: #252526;
}

QGroupBox::title {
    subcontrol-origin: margin;
    left: 10px;
    padding: 0 4px;
    color: #9cdcfe;
    font-weight: 600;
}

QLabel {
    background-color: transparent;
}

QLabel#sectionTitle {
    color: #9cdcfe;
    font-weight: 600;
}

QPushButton {
    background-color: #0e639c;
    color: #ffffff;
    border: 1px solid #1177bb;
    border-radius: 4px;
    padding: 6px 14px;
    min-height: 20px;
}

QPushButton:hover {
    background-color: #1177bb;
}

QPushButton:pressed {
    background-color: #094771;
}

QPushButton:disabled {
    background-color: #3c3c3c;
    color: #7a7a7a;
    border-color: #3c3c3c;
}

QPushButton#danger {
    background-color: #b5342c;
    border-color: #d0443b;
}

QPushButton#danger:hover {
    background-color: #c43d34;
}

QPushButton#ghost {
    background-color: #3a3d41;
    border-color: #4a4d51;
    color: #d4d4d4;
}

QPushButton#ghost:hover {
    background-color: #4a4d51;
}

QComboBox, QSpinBox {
    background-color: #2d2d30;
    border: 1px solid #3c3c3c;
    border-radius: 4px;
    padding: 4px 6px;
    min-height: 20px;
    selection-background-color: #264f78;
}

QComboBox:hover, QSpinBox:hover {
    border-color: #1177bb;
}

QComboBox QAbstractItemView {
    background-color: #2d2d30;
    border: 1px solid #3c3c3c;
    selection-background-color: #264f78;
    color: #d4d4d4;
}

QLineEdit {
    background-color: #2d2d30;
    border: 1px solid #3c3c3c;
    border-radius: 4px;
    padding: 5px 8px;
    selection-background-color: #264f78;
}

QLineEdit:focus {
    border-color: #1177bb;
}

QCheckBox {
    background-color: transparent;
    spacing: 6px;
}

QCheckBox::indicator {
    width: 16px;
    height: 16px;
    border: 1px solid #4a4d51;
    border-radius: 3px;
    background-color: #2d2d30;
}

QCheckBox::indicator:checked {
    background-color: #0e639c;
    border-color: #1177bb;
}

QTableWidget {
    background-color: #1e1e1e;
    alternate-background-color: #232323;
    border: 1px solid #333333;
    border-radius: 6px;
    gridline-color: #2a2a2a;
    selection-background-color: #264f78;
    selection-color: #ffffff;
}

QTableWidget::item {
    padding: 2px 6px;
}

QHeaderView::section {
    background-color: #2d2d30;
    color: #cccccc;
    border: none;
    border-right: 1px solid #3c3c3c;
    border-bottom: 1px solid #3c3c3c;
    padding: 5px 6px;
    font-weight: 600;
}

QScrollBar:vertical {
    background-color: #252526;
    width: 12px;
    border-radius: 6px;
}

QScrollBar::handle:vertical {
    background-color: #4a4d51;
    border-radius: 6px;
    min-height: 24px;
}

QScrollBar::handle:vertical:hover {
    background-color: #5a5d61;
}

QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
    height: 0;
}

QScrollBar:horizontal {
    background-color: #252526;
    height: 12px;
    border-radius: 6px;
}

QScrollBar::handle:horizontal {
    background-color: #4a4d51;
    border-radius: 6px;
    min-width: 24px;
}

QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal {
    width: 0;
}

QStatusBar {
    background-color: #252526;
    border-top: 1px solid #333333;
    color: #cccccc;
}

QStatusBar QLabel {
    background-color: transparent;
    padding: 0 8px;
}

QToolTip {
    background-color: #2d2d30;
    color: #d4d4d4;
    border: 1px solid #4a4d51;
}
"""
