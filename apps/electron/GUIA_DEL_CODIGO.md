# Guía del código — Serial Frame Sniffer (Electron + TypeScript)

> Documentación de referencia para entender cómo funciona esta aplicación por
> dentro. Complementa al [README.md](README.md) (instalación/ejecución) y a la
> [especificación común](../../docs/ESPECIFICACION.md) (contrato funcional).

---

## 1. Propósito

**Serial Frame Sniffer** es un monitor de tramas de un **puerto serie**: lee bytes
entrantes (RX), permite enviar datos (TX) y muestra cada trama con su hora,
dirección, longitud, contenido hexadecimal y su representación ASCII. Tiene dos
modos de trabajo:

- **Puerto real:** abre un puerto serie del sistema y captura el tráfico.
- **Simulación (demo):** genera tramas sintéticas (Modbus/NMEA) sin hardware, para
  ver la interfaz y comparar el diseño con las otras 3 versiones del proyecto.

La UI está en **español**; el código, los identificadores y los literales técnicos
están en **inglés** (convención del proyecto).

---

## 2. Tecnología y procesos

Electron divide la app en tres procesos con permisos distintos:

| Proceso | Carpeta | Permisos | Papel |
|---|---|---|---|
| **Main** | `src/main/` | Node + APIs de Electron | Abre el puerto serie, gestiona la simulación, muestra diálogos de guardado y crea la ventana. |
| **Preload** | `src/preload/` | `ipcRenderer` + `contextBridge` | Puente seguro: expone `window.api` al renderer. |
| **Renderer** | `src/renderer/` | Solo DOM (sin Node) | Toda la UI: tabla, filtros, contadores, botones. |

La comunicación entre renderer y main es **IPC**:

- El renderer **pide acciones** con `ipcRenderer.invoke` (promesa con respuesta).
- El main **empuja eventos** al renderer con `webContents.send` (tramas y estado).

El renderer **nunca** toca el puerto serie directamente: siempre lo hace el main y
le reenvía las tramas por IPC. Esto es una buena práctica de seguridad (aislamiento
de contexto) y evita cargar `serialport` en el renderer.

---

## 3. Árbol de ficheros

```
apps/electron/
├── package.json               # dependencias y scripts (dev / build / typecheck)
├── electron.vite.config.ts    # configuración de electron-vite (build)
├── tsconfig.json              # configuración base de TypeScript
├── tsconfig.node.json         # tipos para main + preload + shared
├── tsconfig.web.json          # tipos para renderer + shared
├── README.md                  # instalación y ejecución
├── GUIA_DEL_CODIGO.md         # este documento
└── src/
    ├── shared/
    │   └── types.ts           # tipos compartidos entre los 3 procesos
    ├── main/                  # proceso principal
    │   ├── index.ts           # ventana + manejadores IPC + estado global
    │   ├── serial-manager.ts  # puerto serie real (serialport)
    │   ├── frame-parser.ts    # troceado de bytes en tramas
    │   ├── simulation.ts      # generador de tramas sintéticas
    │   └── input.ts           # parseo del campo "Enviar" (hex o texto)
    ├── preload/
    │   └── index.ts           # contextBridge: expone window.api
    └── renderer/
        ├── index.html         # maqueta de las 3 zonas
        └── src/
            ├── main.ts        # lógica de la UI
            ├── style.css      # tema oscuro
            └── env.d.ts       # tipado de window.api para TypeScript
```

---

## 4. Qué hace cada fichero

### `src/shared/types.ts`
Define los **tipos compartidos**: `SerialConfig`, `FrameEvent`, `Status`, los
resultados de las operaciones (`ConnectResult`, `SendResult`, `SaveResult`) y la
interfaz `Api` que expone el preload. Al compartirlos, los tres procesos hablan el
mismo "contrato" y TypeScript avisa si algo se desincroniza.

### `src/main/index.ts` (proceso principal)
Punto de entrada del main. Crea la `BrowserWindow`, mantiene el **estado global**
(`connected`, `simulation`, contadores de bytes y tramas) y registra todos los
**manejadores IPC** que el renderer invoca:

- `serial:list-ports` → enumera puertos con `SerialPort.list()`.
- `serial:connect` / `serial:disconnect` → abre/cierra el puerto real.
- `serial:send` → convierte el texto y lo escribe por el puerto (o añade TX en simulación).
- `simulation:set` → arranca/para el generador de tramas sintéticas.
- `capture:save` → muestra el diálogo de guardado y escribe el CSV.

También define `emitFrame()`, que numera cada trama, actualiza contadores y la
envía al renderer por el canal `frame`, y `broadcastStatus()`, que envía el estado
por el canal `status`.

### `src/main/serial-manager.ts`
Clase `SerialManager`: envuelve `serialport`. Abre el puerto con los parámetros
(baudios, datos, paridad, stop, control de flujo), enruta los bytes entrantes a un
`FrameParser` y expone `write()` y `disconnect()`.

### `src/main/frame-parser.ts`
Clase `FrameParser`: convierte un flujo de bytes en **tramas**. Usa dos criterios
del contrato: el **salto de línea** (`\n`, tolerando `\r\n`) y un **timeout de
silencio** (50 ms) para cerrar tramas que no terminan en salto de línea.

### `src/main/simulation.ts`
Clase `Simulation`: cada 200 ms emite una trama sintética alternando **TX** y **RX**.
Genera tramas realistas **Modbus** (con CRC-16 válido) y **NMEA** (GGA/RMC con
checksum válido), con valores aleatorios.

### `src/main/input.ts`
`parseInput()`: interpreta el campo "Enviar". Detecta **pares hex separados por
espacios** (`01 03 00 0A`) o **hex continuo de longitud par** (`0103000A`) y los
convierte en bytes; cualquier otro texto se envía como **UTF-8**.

### `src/preload/index.ts`
Expone `window.api` al renderer mediante `contextBridge`. Cada método envuelve una
llamada `ipcRenderer.invoke`; los métodos `onFrame`/`onStatus`/`onNotify` envuelven
los canales de eventos y devuelven una función para **cancelar la suscripción**.

### `src/renderer/index.html`
Maqueta de la interfaz en **3 zonas** (superior: conexión; central: tabla de tramas;
inferior: estado + controles). Todos los `id` son los que usa `renderer/src/main.ts`.

### `src/renderer/src/main.ts` (renderer)
Toda la lógica de UI: obtiene los elementos del DOM, mantiene el array `frames`,
pinta la tabla (con resaltado de búsqueda y auto-scroll), aplica filtros, gestiona
los botones (conectar, pausar, limpiar, guardar, enviar) y actualiza la barra de
estado y el contador de tramas/s.

### `src/renderer/src/style.css`
Tema oscuro (`#16181d`), paleta con acentos y colores diferenciados para **TX
(verde)** y **RX (azul)**, fuente monoespaciada para hex/ASCII y estilos de los
controles (botones, selects, interruptor).

### `src/renderer/src/env.d.ts`
Declara a TypeScript que `window.api` existe y tiene el tipo `Api`, para que el
renderer tenga autocompletado y comprobación de tipos.

---

## 5. Flujo de datos

### 5.1 Conexión a un puerto real

```
renderer (main.ts)
  handleConnect()
    └─> window.api.connect(config)          [preload]
          └─> ipcRenderer.invoke('serial:connect', config)
                └─> main/index.ts: ipcMain.handle('serial:connect')
                      └─> serialManager.connect(config)      [SerialPort]
                      └─> broadcastStatus() → canal "status"
```

### 5.2 Llegada de bytes (RX)

```
SerialPort 'data'  (serial-manager.ts)
  └─> FrameParser.push(chunk)               [trocea en tramas]
        └─> onFrame(data)
              └─> main/index.ts: emitFrame('RX', data)
                    └─> webContents.send('frame', frame)
                          └─> renderer: window.api.onFrame
                                └─> appendFrame(frame) → fila en la tabla
```

### 5.3 Simulación

```
main/index.ts: ipcMain.handle('simulation:set', true)
  └─> Simulation.start()
        └─> cada 200 ms: emitNext()
              └─> onFrame(dir, data) → emitFrame(dir, data)
                    └─> canal "frame" → renderer (igual que RX real)
```

### 5.4 Envío (TX)

```
renderer: handleSend()
  └─> window.api.send(text)
        └─> main/index.ts: ipcMain.handle('serial:send')
              ├─> parseInput(text) → bytes
              ├─> (simulación) emitFrame('TX', data)
              └─> (puerto real) serialManager.write(data) + emitFrame('TX', data)
```

### 5.5 Estado y contadores

El main es la **única fuente de verdad** de los contadores. Cada vez que cambian
(`emitFrame` o conexiones), llama a `broadcastStatus()`, que envía un objeto
`Status` por el canal `status`. El renderer lo recibe en `applyStatus()` y pinta la
barra de estado.

### 5.6 Guardar captura

```
renderer: handleSave()
  └─> buildCsv() → contenido CSV (con BOM UTF-8)
        └─> window.api.saveCapture(content)
              └─> main: ipcMain.handle('capture:save')
                    ├─> dialog.showSaveDialog(...)
                    └─> writeFile(ruta, content, 'utf8')
```

---

## 6. Convenciones del código

- **Comentarios en español**; identificadores y literales técnicos en inglés.
- Los canales IPC usan el prefijo `serial:` y `capture:`, y los canales de eventos
  (`frame`, `status`, `notify`) son cadenas sin prefijo.
- El renderer recibe tramas como `FrameEvent` (bytes en `data`) y hace el formateo
  hex/ASCII localmente, para mantener el formato como responsabilidad de la UI.
- El **auto-scroll** de la tabla respeta la posición del usuario: solo baja si ya
  estaba cerca del final (ver `isNearBottom()`).
