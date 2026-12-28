"""Entry point for the Serial Frame Sniffer (Python + PySide6)."""

from __future__ import annotations

import sys

from PySide6.QtWidgets import QApplication

from app import theme
from app.main_window import MainWindow


def main() -> int:
    app = QApplication(sys.argv)
    app.setApplicationName("Serial Frame Sniffer")
    app.setStyleSheet(theme.DARK_QSS)
    window = MainWindow()
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
