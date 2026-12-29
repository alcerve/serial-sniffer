# Guía del código — Serial Frame Sniffer (Tauri v2)

> Documentación de referencia del código fuente de la versión **Tauri v2** del proyecto
> Serial Frame Sniffer. Explica el propósito general, la estructura de ficheros y el flujo de
> datos de extremo a extremo, sin entrar en cada línea (el detalle línea a línea está en los
> propios comentarios de `src/*.ts` y `src-tauri/src/*.rs`).
>
> Especificación común: [`docs/ESPECIFICACION.md`](../../docs/ESPECIFICACION.md).

## 1. Propósito de la aplicación

**Serial Frame Sniffer** es un monitor de tramas de un puerto serie. Permite:

- **Capturar** los bytes que entran (RX) y enviar (TX) por un puerto serie real.
- **Agrupar** esos bytes en *tramas* delimitadas por salto de línea o por un silencio de 50 ms.
- **Visualizar** cada trama en una tabla con hora, dirección, longitud, hexadecimal y ASCII.
- **Simular** tramas sintéticas (Modbus/NMEA) sin hardware, para comparar el diseño gráfico.
- **Filtrar, pausar, limpiar y guardar** la captura.

La interfaz está en **español**; el código, los identificadores y los literales técnicos están en
**inglés**, tal y como exige el contrato.

## 2. Arquitectura general

Tauri v2 une dos mundos:

- **Frontend web** (HTML/CSS/TypeScript) que pinta la interfaz y maneja la interacción del usuario.
- **Backend Rust** que accede al hardware (puerto serie) y expone esa funcionalidad al frontend.

Ambos se comunican por dos mecanismos:

| Mecanismo | Dirección | Uso en esta app |
|---|---|---|
| **Comandos IPC** (`#[tauri::command]` + `invoke`) | frontend → Rust (petición/respuesta) | listar puertos, abrir/cerrar puerto, enviar TX |
| **Eventos** (`app.emit` + `listen`) | Rust → frontend (push en tiempo real) | notificar cada trama RX recibida |

## 3. Árbol de ficheros

```
apps/tauri/
├── GUIA_DEL_CODIGO.md       ← este documento
├── package.json             # dependencias y scripts npm (vite, tauri, typescript)
├── index.html               # estructura estática de la interfaz (3 zonas)
├── vite.config.ts           # configuración del bundler Vite
├── tsconfig.json            # configuración del compilador TypeScript
├── src/
│   ├── main.ts              # TODA la lógica del frontend
│   └── styles.css           # tema oscuro y estilos de la interfaz
└── src-tauri/
    ├── Cargo.toml           # dependencias Rust (tauri, serialport, serde)
    ├── build.rs             # script de build de Tauri (genera recursos de Windows)
    ├── tauri.conf.json      # configuración de la app (ventana, build, bundle, iconos)
    ├── capabilities/
    │   └── default.json     # permisos IPC que se conceden a la ventana
    ├── icons/               # iconos de la aplicación (ICO + PNG)
    └── src/
        ├── main.rs          # punto de entrada del binario
        ├── lib.rs           # construcción del runtime de Tauri + registro de comandos
        └── serial.rs        # estado, comandos IPC y bucle de lectura del puerto serie
```

## 4. Qué hace cada fichero

### Frontend (web)

- **`index.html`** — Esqueleto de la interfaz. Define la cabecera y las tres zonas del layout
  (configuración / vista de tramas / barra de estado + controles). Cada control tiene un `id`
  que `src/main.ts` usa para engancharse. No contiene lógica.
- **`src/main.ts`** — El corazón del frontend. Guarda el estado (frames, contadores, flags),
  pinta las tramas en la tabla, aplica filtros, gestiona el modo simulación, llama a los
  comandos de Rust mediante `invoke`, se suscribe al evento `rx-frame` y maneja pausar/limpiar/
  guardar/enviar.
- **`src/styles.css`** — Aspecto visual: paleta oscura (`#1e1e1e`), colores TX (verde) / RX
  (azul), fuente monoespaciada para hex/ASCII, layout de 3 zonas y estilos de controles.
- **`vite.config.ts`** — Configuración de Vite: puerto fijo 1420 (que `tauri.conf.json` usa en
  `devUrl`) y carpeta de salida `dist/`.

### Backend (Rust)

- **`src/main.rs`** — Punto de entrada del binario. Solo llama a `run()` de la librería.
- **`src/lib.rs`** — Construye la aplicación Tauri: registra el estado compartido (`AppState`)
  y los cuatro comandos IPC, y arranca el runtime.
- **`src/serial.rs`** — Todo lo relativo al puerto serie: el estado compartido, los comandos
  (`list_ports`, `open_port`, `close_port`, `send_data`) y el hilo de lectura que agrupa bytes
  en tramas y las emite como eventos `rx-frame`.
- **`build.rs`** — Script de build que ejecuta `tauri_build::build()`; genera los recursos de
  Windows (icono, manifiesto) y los esquemas de capabilities.
- **`tauri.conf.json`** — Configuración declarativa: nombre, identificador, definición de la
  ventana (título/tamaño), comandos de build (`pnpm dev`/`pnpm build`), `frontendDist` e iconos.
- **`capabilities/default.json`** — Concede los permisos IPC `core:default` a la ventana
  principal (necesarios para que `invoke`/`listen` funcionen).
- **`Cargo.toml`** — Declara el crate y sus dependencias: `tauri` 2, `serialport` 4 y `serde`.

## 5. Flujo de datos de extremo a extremo

### 5.1 Arranque

1. `src/main.rs` → `run()` en `lib.rs` construye la app, registra `AppState` y los comandos, y
   abre la ventana con el frontend de `index.html`.
2. Al cargar el frontend, `src/main.ts` ejecuta `init()`: refresca la lista de puertos, pinta la
   barra de estado y se suscribe al evento `rx-frame`.

### 5.2 Listar puertos

1. El usuario pulsa **Refrescar** → `refreshPorts()` en `main.ts`.
2. `invoke("list_ports")` → `list_ports()` en `serial.rs`.
3. Rust llama a `serialport::available_ports()` y devuelve `Vec<PortInfo>` (nombre + descripción).
4. El frontend rellena el `<select id="port-select">`.

### 5.3 Conectar (puerto real)

1. El usuario elige puerto/parámetros y pulsa **Conectar** → `connectPort()`.
2. El frontend construye un objeto `SerialConfig` y llama a `invoke("open_port", { config })`.
3. En Rust, `open_port()` convierte los parámetros a enums de `serialport`, abre el puerto con
   un timeout de lectura de 50 ms, clona el manejador (`try_clone`) y:
   - guarda el manejador original en `AppState.port` (para **escribir**),
   - lanza un hilo `read_loop` con el clon (para **leer**).
4. El frontend marca `connected = true` y cambia el botón a **Desconectar**.

### 5.4 Recepción (RX) — el flujo principal

1. El hilo `read_loop` lee bytes del puerto en un bucle.
2. Acumula los bytes en un buffer y los divide en tramas:
   - cuando aparece un `\n` (delimitador), o
   - cuando pasan 50 ms sin datos (silencio, vía el timeout de lectura).
3. Por cada trama completa, Rust emite el evento `rx-frame` con `{ data: Vec<u8> }`.
4. El frontend, suscrito con `listen("rx-frame", …)`, recibe el evento y llama a
   `addFrame("RX", bytes)`.
5. `addFrame` incrementa los contadores de RX, crea un objeto `Frame` con la hora formateada y,
   si no está en pausa y pasa los filtros, añade una fila a la tabla y hace auto-scroll.

### 5.5 Envío (TX)

1. El usuario escribe texto o hex y pulsa **Enviar** → `onSend()`.
2. `parseTxInput()` interpreta la entrada (hex si son solo dígitos hex, si no texto UTF-8 + CRLF).
3. Si hay puerto abierto, `invoke("send_data", { data })` → `send_data()` escribe y vacía el
   buffer del puerto.
4. El frontend añade la trama TX a la vista (`addFrame("TX", bytes)`) y suma sus bytes al
   contador de TX.

### 5.6 Desconectar

1. **Desconectar** → `disconnectPort()` → `invoke("close_port")`.
2. `close_port()` pone la bandera `stop` a `true` (el hilo de lectura termina en ≤ 50 ms) y
   suelta el manejador (`AppState.port = None`).

### 5.7 Simulación (demo sin hardware)

1. El usuario activa **Simulación** → `startSimulation()`: desconecta el puerto real si estaba
   abierto, deshabilita los controles de conexión y lanza un `setInterval` de 200 ms.
2. `generateSimFrame()` alterna tramas TX/RX sintéticas (petición/respuesta Modbus y frases
   NMEA) llamando directamente a `addFrame`, **sin tocar Rust**.
3. Al desactivar, `stopSimulation()` detiene el intervalo y rehabilita los controles.

## 6. Modelo de datos de una trama

Tanto en el frontend como en el backend, una trama es una lista de bytes con dirección:

- **Frontend** (`Frame` en `main.ts`): `id`, `timestamp`, `time` (HH:MM:SS.mmm), `dir` (TX/RX),
  `bytes` (`number[]`).
- **Backend** (evento `rx-frame`): `RxFrame { data: Vec<u8> }` — solo los bytes, porque la hora
  y el índice los calcula el frontend para que coincidan con los de la simulación.

## 7. Dónde empiezo a leer si quiero modificar algo

| Quiero… | Leo / toco |
|---|---|
| Cambiar el aspecto o añadir un control | `index.html` + `src/styles.css` |
| Cambiar comportamiento del frontend (filtros, simulación, guardado) | `src/main.ts` |
| Cambiar cómo se abre/lee/escribe el puerto | `src-tauri/src/serial.rs` |
| Añadir un comando IPC nuevo | `serial.rs` (función) + `lib.rs` (registrar) + `main.ts` (invoke) |
| Cambiar el título/tamaño de la ventana o los comandos de build | `tauri.conf.json` |
| Cambiar dependencias Rust | `Cargo.toml` |
