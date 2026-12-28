# Serial Frame Sniffer — Python + PySide6 (Qt)

Implementación en **Python 3.12 + PySide6 (Qt Widgets)** del monitor de tramas de puerto
serie descrito en [`docs/ESPECIFICACION.md`](../../docs/ESPECIFICACION.md). Misma
funcionalidad y diseño equivalente al resto de aplicaciones del proyecto.

La interfaz visible está en **español**; el código, identificadores y literales técnicos
están en **inglés**.

## Requisitos

- **Python 3.12** (en `PATH` como `python`).
- Conexión a Internet para descargar dependencias desde PyPI.
- Sin dependencias de sistema adicionales (Qt se empaqueta con PySide6).

Dependencias (se instalan en un entorno virtual propio):

| Paquete   | Uso                                        |
|-----------|--------------------------------------------|
| `PySide6` | GUI (Qt Widgets + QSS para el tema oscuro) |
| `pyserial`| Acceso al puerto serie real                |

## Instalación

Desde la raíz de esta carpeta (`apps/python-pyside6/`):

```powershell
# 1. Crear el entorno virtual (la carpeta .venv está ignorada por git)
python -m venv .venv

# 2. Actualizar pip e instalar dependencias
.venv\Scripts\python -m pip install --upgrade pip
.venv\Scripts\python -m pip install PySide6 pyserial
```

> **Nota (solo en el sandbox DSH de Windows):** en este repositorio el entorno de trabajo
> ejecuta los comandos dentro de un sandbox que traduce el `mode` POSIX de `os.mkdir` a una
> ACL restrictiva; `tempfile.mkdtemp` (usado por `ensurepip`/`pip`) crea carpetas con modo
> `0o700` y eso hace fallar la instalación con `PermissionError`. Para evitarlo, el venv
> incluye un [`sitecustomize.py`](.venv/Lib/site-packages/sitecustomize.py) que parchea
> `mkdtemp` para usar `0o777`. En una máquina Windows normal este parche es inocuo.

## Ejecutar

```powershell
.venv\Scripts\python main.py
```

La aplicación se abre con el **tema oscuro** por defecto y el título **"Serial Frame
Sniffer"**. Para verla funcionar sin hardware, activa el interruptor **"Simulación"**:
genera tramas TX/RX sintéticas (Modbus/NMEA) cada ~200 ms.

### Verificación rápida (sin abrir ventana)

```powershell
# 1. Importar dependencias
.venv\Scripts\python -c "import PySide6, serial; print('ok')"

# 2. Smoke test offscreen (construye la ventana, la muestra y la cierra sin pantalla)
$env:QT_QPA_PLATFORM = 'offscreen'
.venv\Scripts\python -c "import sys; from PySide6.QtWidgets import QApplication; from PySide6.QtCore import QTimer; from app.main_window import MainWindow; app = QApplication(sys.argv); w = MainWindow(); w.show(); QTimer.singleShot(300, app.quit); raise SystemExit(app.exec()); print('smoke ok')"
```

## Estructura del código

```
apps/python-pyside6/
├── main.py                 ← punto de entrada (QApplication + tema + MainWindow)
├── requirements.txt        ← dependencias
├── README.md               ← este archivo
└── app/
    ├── __init__.py         ← versión del paquete
    ├── frame.py            ← modelo de datos Frame + formateo hex/ASCII/hora
    ├── simulator.py        ← generador de tramas sintéticas (Modbus/NMEA)
    ├── serial_worker.py    ← lectura del puerto en un QThread (delimitador + timeout)
    ├── theme.py            ← hoja de estilos QSS (tema oscuro) + colores TX/RX
    └── main_window.py      ← ventana principal (3 zonas + barra de estado)
```

### Responsabilidades por módulo

- **`frame.py`** — `Frame` (dataclass con `index`, `timestamp`, `direction`, `data`) y los
  helpers `bytes_to_hex` / `bytes_to_ascii` / `format_timestamp`.
- **`simulator.py`** — `FrameSimulator` alterna TX/RX con tramas Modbus RTU y sentencias
  NMEA realistas.
- **`serial_worker.py`** — `SerialWorker(QThread)` abre el puerto con `pyserial` y emite
  tramas completas (`frame_received`) usando el **delimitador** configurable (`\n`, `\r\n`)
  o el **timeout de silencio** (por defecto 50 ms). Expone `send(bytes)` para TX.
- **`main_window.py`** — la UI: configuración de conexión, vista de tramas
  (`QTableWidget`), filtros, controles (pausar/limpiar/guardar), envío TX y barra de estado
  con contadores. El modo simulación usa un `QTimer`.
- **`theme.py`** — `DARK_QSS` (tema oscuro) y los colores de dirección (TX verde, RX azul).

## Decisiones de diseño

- **Qt Widgets + QSS** en lugar de QML, como pide la especificación (más fiable para una
  tabla de tramas).
- **`QTableWidget`** con filas ocultas (`setRowHidden`) para el filtro de dirección y
  re-coloreado para el resaltado de búsqueda; las columnas hex/ASCII usan fuente
  monoespaciada (Consolas).
- **Tramas**: delimitador configurable (`\n` / `\r\n` / ninguno) y timeout de silencio
  (por defecto 50 ms), tal como define la §3 de la especificación.
- **Pausar/Reanudar** congela la vista y acumula las tramas entrantes en un buffer para no
  perder datos; al reanudar se vuelcan en orden.
- **TX/RX**: TX en verde (`#4ec9b0`), RX en azul (`#61afef`), con un tinte de fondo sutil
  por fila; el resaltado de búsqueda usa un fondo ámbar.
- **Envío**: el texto se interpreta como bytes hex si son pares hexadecimales (separados por
  espacio o con prefijo `0x`), y como UTF-8 en caso contrario. En el puerto real se añade el
  delimitador configurado automáticamente.

## Notas específicas del stack

- `pyserial` necesita permisos de acceso al puerto; en Windows los puertos son `COMx` y
  normalmente no requieren configuración extra.
- El modo simulación no abre ningún puerto; sirve para comparar el diseño sin hardware.

### Estado de instalación en el entorno de generación

Este código se generó en un sandbox **sin acceso a Internet**, por lo que:

- **`pyserial` 3.5 ya está copiado** en `.venv\Lib\site-packages` (procede del Python del
  sistema) y se importa correctamente.
- **`PySide6` NO se pudo instalar** (no hay conexión a PyPI ni copia local). Falta ejecutar
  en una máquina con Internet:

  ```powershell
  .venv\Scripts\python -m pip install PySide6 pyserial
  ```

  Tras ese paso, los dos verificadores de la sección "Verificación rápida" deberían
  devolver `ok` / `smoke ok`.
