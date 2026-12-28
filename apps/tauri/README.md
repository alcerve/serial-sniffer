# Serial Frame Sniffer — Tauri v2

Implementación de la aplicación **Serial Frame Sniffer** con **Tauri v2** (backend Rust +
frontend web HTML/CSS/TypeScript). Cumple la
[especificación común](../../docs/ESPECIFICACION.md): misma funcionalidad y diseño
equivalente al resto de stacks.

## Requisitos

- **Rust** 1.100+ (`rustc` / `cargo`), toolchain `x86_64-pc-windows-msvc`.
- **Node.js** 24+ y **pnpm** (o npm).
- En Windows, para **compilar y ejecutar** (`tauri dev` / `tauri build`) se necesita el
  enlazador MSVC (Build Tools de Visual Studio con «Desarrollo para escritorio con C++») y
  **WebView2 Runtime** (suele venir preinstalado en Windows 10/11).
  > Para verificar solo el código, `cargo check` no necesita el enlazador ni WebView2.

## Instalación de dependencias

```bash
# 1. Dependencias del frontend (desde apps/tauri)
pnpm install
# (equivalente con npm: npm install)

# 2. El backend se compila con cargo; la primera vez descarga los crates.
cd src-tauri
cargo fetch
```

## Cómo ejecutar

```bash
# Desde apps/tauri
pnpm tauri dev
# o, si usas npm:
npm run tauri dev
```

Esto levanta el servidor Vite y abre la ventana nativa de Tauri.

## Cómo compilar

```bash
# Frontend (Vite -> dist/)
pnpm build

# Backend (verificación sin enlazador)
cd src-tauri
cargo check

# Binario empaquetado (requiere enlazador MSVC + WebView2)
cd ..
pnpm tauri build
```

## Estructura

```
apps/tauri/
├── package.json           # dependencias y scripts del frontend
├── index.html             # estructura de la UI (3 zonas)
├── vite.config.ts         # configuración de Vite (puerto 1420, salida dist/)
├── tsconfig.json
├── src/
│   ├── main.ts            # lógica del frontend (invoke, eventos, simulación)
│   └── styles.css         # tema oscuro y estilos
└── src-tauri/
    ├── Cargo.toml         # dependencias Rust (tauri 2, serialport 4)
    ├── build.rs
    ├── tauri.conf.json    # ventana, identificador, comandos de build
    ├── capabilities/
    │   └── default.json   # permisos IPC (core:default)
    └── src/
        ├── main.rs        # punto de entrada
        ├── lib.rs         # builder de Tauri + registro de comandos
        └── serial.rs      # estado, comandos IPC y bucle de lectura serie
```

## Funcionalidad

- **Conexión serie real** (crate `serialport`): lista de puertos + refrescar, baudios
  (9600–230400), bits de datos (7/8), paridad (ninguna/par/impar), bits de parada (1/2),
  control de flujo (ninguno/RTS-CTS/XON-XOFF), Conectar/Desconectar.
- **Modo simulación**: interruptor que genera tramas TX/RX sintéticas (Modbus / NMEA) cada
  200 ms, íntegramente en el frontend (`setInterval`).
- **Vista de tramas**: columnas `#`, `Hora (HH:MM:SS.mmm)`, `Dir`, `Longitud`,
  `Hexadecimal`, `ASCII`; color verde para TX y azul para RX; fuente monoespaciada;
  auto-scroll inteligente.
- **Filtros**: por dirección (Todo/Solo TX/Solo RX) y búsqueda de texto o hex.
- **Controles**: Pausar/Reanudar (sin perder datos), Limpiar, Guardar captura (CSV) y
  campo de envío TX (texto UTF-8 o bytes hex).
- **Barra de estado**: estado de conexión + contadores de bytes RX, bytes TX y nº de tramas.

## Comunicación Rust ⇄ frontend

- **Comandos Tauri** (`#[tauri::command]` + `invoke`): `list_ports`, `open_port`,
  `close_port`, `send_data`.
- **Eventos** (`app.emit` + `listen`): el hilo lector emite `rx-frame` con cada trama RX en
  tiempo real.

## Notas específicas

- La **delimitación de tramas** se hace en Rust: salto de línea (`\n`) **o** silencio de
  50 ms (timeout de lectura), según §3 de la especificación.
- Se incluye un icono de aplicación propio en `src-tauri/icons/` (generado sin dependencias
  externas) referenciado en `bundle.icon`. En Windows, `tauri-build` requiere `icon.ico`
  para incrustar el recurso de la ventana.
- El frontend detecta si corre dentro de Tauri (`__TAURI_INTERNALS__`); así el modo
  simulación también puede previsualizarse con `pnpm dev` en un navegador normal.
