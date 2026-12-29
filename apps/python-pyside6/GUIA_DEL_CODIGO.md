# Guía del código — Serial Frame Sniffer (Python + PySide6)

Documentación del código fuente de la aplicación. Está pensada para que cualquier persona
entienda **qué hace cada parte y por qué**, sin necesidad de leer la especificación completa.
La especificación funcional y de diseño está en
[`docs/ESPECIFICACION.md`](../../docs/ESPECIFICACION.md).

> Convención del proyecto: la **interfaz visible** está en **español**; el **código, los
> identificadores y los literales técnicos** están en **inglés**. Los comentarios del código
> fuente están en **español** (como esta guía).

## 1. Propósito

`apps/python-pyside6` es un **monitor de tramas de un puerto serie** (sniffer) con dos modos:

- **Puerto real** (`pyserial`): abre un `COMx`, lee los bytes entrantes (RX), permite enviar
  (TX) y muestra cada trama con su hora, dirección, longitud, hex y ASCII.
- **Simulación** (`QTimer`): sin hardware, genera tramas sintéticas Modbus/NMEA cada ~200 ms
  para poder ver y comparar la interfaz.

Ambos modos comparten la misma vista, los mismos filtros y los mismos controles
(pausar/limpiar/guardar), tal como exige la especificación.

## 2. Árbol de ficheros

```
apps/python-pyside6/
├── main.py                 ← punto de entrada: crea QApplication, aplica el tema y abre la ventana
├── requirements.txt        ← dependencias (PySide6, pyserial) [no se documenta en el código]
├── README.md               ← instalación, ejecución y notas del stack
├── GUIA_DEL_CODIGO.md      ← este documento
└── app/
    ├── __init__.py         ← marca el paquete y declara la versión
    ├── frame.py            ← modelo Frame + formateo (hex/ASCII/hora)
    ├── simulator.py        ← generador de tramas sintéticas (Modbus/NMEA)
    ├── serial_worker.py    ← lectura del puerto en un QThread (delimitación de tramas)
    ├── theme.py            ← QSS del tema oscuro + colores TX/RX
    └── main_window.py      ← ventana principal (UI, filtros, controles, estado)
```

## 3. Qué hace cada fichero

### `main.py`
Punto de entrada. Crea el `QApplication`, le asigna el **nombre** de la aplicación, aplica la
**hoja de estilos** (`theme.DARK_QSS`) a todos los widgets, instancia `MainWindow`, la muestra
y entra en el **bucle de eventos** (`app.exec()`). Es el único fichero que se ejecuta
directamente.

### `app/__init__.py`
Marca `app` como paquete Python e indica la versión (`__version__`). No contiene lógica.

### `app/frame.py`
Define el **modelo de datos** y las utilidades de formateo:

- `format_timestamp(dt)` → `HH:MM:SS.mmm` (milisegundos con 3 dígitos).
- `bytes_to_hex(data)` → `"01 03 00 …"` (pares hex en mayúscula separados por espacio).
- `bytes_to_ascii(data)` → texto ASCII donde los no imprimibles se muestran como `.`.
- `Frame` (dataclass): campos `index`, `timestamp`, `direction` (`TX`/`RX`), `data`, y
  propiedades `length`, `hex_str` y `ascii_str`.

Es la "moneda común" que viaja entre el hilo de lectura, el simulador y la vista.

### `app/simulator.py`
`FrameSimulator` produce tramas sintéticas realistas. Mantiene dos catálogos:

- `TX_POOL`: peticiones **Modbus RTU** (lo que la app "transmite").
- `RX_POOL`: respuestas **Modbus RTU** + sentencias **NMEA** (lo que el dispositivo "envía").

`next_frame()` alterna la dirección (`TX` → `RX` → `TX` …) y elige una trama al azar del
catálogo correspondiente. Acepta una **semilla** para que los resultados sean reproducibles.

### `app/serial_worker.py`
`SerialWorker(QThread)` es el lector del puerto en **segundo plano**. Esto es clave: la lectura
bloqueante no puede estar en el hilo de la UI o la ventana se congelaría.

- Abre el puerto con `serial.Serial(timeout=0.02, …)`.
- En `run()` lee en bucle y acumula bytes en `_buffer`.
- **Delimitación de tramas** (ver §4): parte el buffer por el **delimitador** (`\n` o `\r\n`)
  o cierra la trama por **timeout de silencio** (50 ms por defecto).
- Comunica resultados a la UI mediante **señales**:
  - `frame_received(bytes)` — trama RX completa.
  - `frame_sent(bytes)` — eco de una trama TX.
  - `error(str)`, `port_opened()`, `port_closed()` — eventos de ciclo de vida.
- `send(data)` escribe al puerto y emite el eco TX; `stop()` pide salir del bucle.

### `app/theme.py`
Contiene el **tema visual**:

- Constantes de color: `TX_COLOR` (verde), `RX_COLOR` (azul), `TX_BG`/`RX_BG` (fondos de fila)
  y `SEARCH_BG` (resaltado de búsqueda).
- `DARK_QSS`: la **hoja de estilos** completa (fondo `#1e1e1e`, acentos, botones, tabla,
  scrollbars, barra de estado, tooltips). Es un único literal de cadena aplicado en `main.py`.

### `app/main_window.py`
`MainWindow(QMainWindow)` es la **ventana principal** y concentra casi toda la lógica de UI:

- **Zona superior** (`_build_connection_box`): configuración de conexión (puerto, baudios,
  datos, paridad, stop, flujo, delimitador, silencio), botón Conectar/Desconectar, interruptor
  Simulación y campo Enviar.
- **Zona central** (`_build_filters_bar` + `_build_table`): filtros de dirección/búsqueda y la
  tabla de tramas (`QTableWidget`).
- **Zona inferior** (`_build_bottom_controls`): Pausar/Reanudar, Limpiar, Guardar captura.
- **Barra de estado**: estado de conexión + contadores (bytes RX/TX y nº de tramas).

También gestiona el **estado** (`_connected`, `_sim_mode`, `_paused`, contadores) y coordina el
`QTimer` de simulación.

## 4. Flujo de datos (captura → delimitación → vista)

### 4.1. Captura en el puerto real

1. El usuario elige los parámetros y pulsa **Conectar** → `MainWindow._connect()`.
2. Se crea `SerialWorker` con esos parámetros y se conectan sus **señales** a los slots de
   `MainWindow` (`_on_frame_received`, `_on_frame_sent`, etc.).
3. `SerialWorker.start()` lanza el hilo; `run()` abre el puerto y emite `port_opened`, que
   actualiza la UI a "Conectado".

### 4.2. Delimitación de tramas

Dentro de `SerialWorker.run()`:

- Se leen hasta 4096 bytes con `read()`. Si llegan datos, se acumulan en `_buffer`.
- **Con delimitador** (`\n` o `\r\n`): `_split_frames()` busca el delimitador en el buffer y,
  cada vez que lo encuentra, emite la trama que queda antes (descartando el delimitador).
- **Sin delimitador (solo timeout)**: si no llegan bytes durante `silence_ms` y el buffer no
  está vacío, `_flush()` emite lo acumulado como una trama completa.

Cada trama completa se emite con la señal `frame_received(bytes)`.

### 4.3. De la señal a la vista

1. `MainWindow._on_frame_received(data)` llama a `_handle_frame("RX", data)`.
2. `_handle_frame` crea un `Frame` con número de orden (`_index_counter`) y hora
   (`format_timestamp()`), y:
   - si la captura está **pausada**, lo guarda en `_pending` (no se pierde);
   - si no, llama a `_add_frame`.
3. `_add_frame` añade el `Frame` a `self._frames`, actualiza contadores (tramas y bytes) e
   inserta la fila en la tabla con `_append_row`.
4. `_append_row` crea las 6 celdas, aplica la **fuente monoespaciada** a Hex/ASCII y llama a
   `_style_row` (colores TX/RX y resaltado de búsqueda) y `_apply_direction_filter_row`
   (ocultar filas según el filtro). Si el usuario está al final (`_follow_tail`), hace
   auto-scroll.

### 4.4. Envío (TX)

- El usuario escribe en el campo **Enviar** y pulsa el botón (o Enter) → `_send_data()`.
- `_encode_send_text()` interpreta el texto: si es **hex** (pares hexadecimales, con o sin
  prefijo `0x`) lo convierte con `bytes.fromhex`; si no, lo codifica como **UTF-8**.
- En **simulación**, se añade una trama TX a la vista. En **puerto real**, se añade el
  delimitador configurado y se llama a `SerialWorker.send()`, que escribe al puerto y emite
  `frame_sent`, reflejado como trama TX.

### 4.5. Modo simulación

- Al activar **Simulación** (`_on_sim_toggled`), arranca el `QTimer` (`_sim_timer`).
- Cada 200 ms, `_on_sim_tick` pide a `FrameSimulator.next_frame()` una trama TX o RX y la
  procesa por el **mismo camino** (`_handle_frame`) que una trama real. Por eso la simulación
  pausa/limpia/guarda exactamente igual que el puerto real.

## 5. Concurrencia y señales (resumen)

- Toda la **lectura serie** ocurre en `SerialWorker` (un `QThread` separado).
- La **UI** (tabla, contadores, mensajes) solo se modifica en el **hilo principal**, a través
  de los slots conectados a las señales de `SerialWorker`. Qt encola estas llamadas de forma
  segura (`QueuedConnection`), evitando condiciones de carrera y congelaciones.

## 6. Cómo probar un cambio

Tras editar, verifica que el código compila (no cambia la lógica):

```powershell
.venv\Scripts\python -m py_compile main.py app\__init__.py app\frame.py app\simulator.py app\serial_worker.py app\theme.py app\main_window.py
```

Y para arrancar (con Internet para instalar dependencias si faltan):

```powershell
.venv\Scripts\python main.py
```
