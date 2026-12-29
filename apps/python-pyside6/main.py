"""Punto de entrada de Serial Frame Sniffer (Python + PySide6)."""

# Habilita anotaciones de tipo diferidas (compatibles con Python 3.9 y posteriores).
from __future__ import annotations

# Acceso a sys.argv y a la salida del proceso.
import sys

# QApplication es el objeto raíz de cualquier aplicación Qt.
from PySide6.QtWidgets import QApplication

# Hoja de estilos (QSS) y colores del tema oscuro.
from app import theme
# Ventana principal donde se monta toda la interfaz.
from app.main_window import MainWindow


def main() -> int:
    # Crea la aplicación Qt pasándole los argumentos del proceso (habilita flags de Qt).
    app = QApplication(sys.argv)
    # Nombre visible de la aplicación, usado por Qt en el gestor de ventanas.
    app.setApplicationName("Serial Frame Sniffer")
    # Aplica el tema oscuro (QSS) a todos los widgets de la aplicación.
    app.setStyleSheet(theme.DARK_QSS)
    # Construye la ventana principal; todo el arranque de la UI ocurre en su constructor.
    window = MainWindow()
    # Muestra la ventana en pantalla.
    window.show()
    # Entra en el bucle de eventos de Qt; devuelve el código de salida al cerrar.
    return app.exec()


if __name__ == "__main__":
    # Al ejecutar `python main.py`: lanza la aplicación y propaga su código de salida.
    raise SystemExit(main())
