# Serial Frame Sniffer — Electron + TypeScript

Implementación en **Electron + TypeScript** (con [electron-vite](https://electron-vite.org)) de la
[especificación común](../../docs/ESPECIFICACION.md) del proyecto *Serial Frame Sniffer*.

La interfaz está en **español**; el código y los identificadores están en **inglés**.

## Requisitos

- **Node.js 24** (probado con 24.22.1).
- **pnpm 12** (o **npm 11**) para instalar dependencias.
- Windows 10/11 (el puerto serie usa `serialport` con binarios N-API precompilados).

## Instalación

```bash
cd apps/electron
pnpm install
```

> Nota: el fichero `.npmrc` local redirige el almacén y la caché de pnpm a
> `.pnpm-store/` y `.pnpm-cache/` dentro de esta carpeta, para no escribir fuera
> del proyecto.

## Ejecutar (desarrollo)

```bash
pnpm dev
```

Esto arranca Vite para el renderer y lanza Electron. La ventana se abre con el
título **Serial Frame Sniffer**.

## Compilar

```bash
pnpm build
```

Genera en `out/` los bundles de `main`, `preload` y `renderer` (sin empaquetar).

Para comprobar los tipos:

```bash
pnpm typecheck
```

## Estructura

```
apps/electron/
├── package.json
├── electron.vite.config.ts
├── tsconfig.json / tsconfig.node.json / tsconfig.web.json
├── src/
│   ├── main/                 # proceso principal (Node)
│   │   ├── index.ts          # ventana + IPC (serial, simulacion, guardar)
│   │   ├── serial-manager.ts # apertura/lectura/escritura del puerto real
│   │   ├── frame-parser.ts   # delimitacion por salto de linea + timeout de silencio
│   │   ├── simulation.ts     # tramas sinteticas Modbus/NMEA (200 ms)
│   │   └── input.ts          # parseo del campo Enviar (hex o texto)
│   ├── preload/
│   │   └── index.ts          # contextBridge: expone window.api al renderer
│   ├── shared/
│   │   └── types.ts          # tipos compartidos (SerialConfig, FrameEvent, Status…)
│   └── renderer/
│       ├── index.html        # layout en 3 zonas (superior/central/inferior)
│       └── src/
│           ├── main.ts       # logica de UI, filtros, tabla, contadores
│           ├── style.css     # tema oscuro
│           └── env.d.ts      # tipado de window.api
└── README.md
```

## Arquitectura

- El **puerto serie** se abre en el **proceso principal** (`serial-manager.ts`).
  Los bytes entrantes se trocean en tramas con `frame-parser.ts` (salto de línea
  o 50 ms de silencio) y se envían al renderer por `webContents.send('frame', …)`.
- El renderer **pide acciones** con `ipcRenderer.invoke` (listar puertos, conectar,
  desconectar, enviar, activar simulación, guardar captura).
- El **modo simulación** (`simulation.ts`) genera tramas TX/RX sintéticas
  (Modbus y NMEA) cada 200 ms (5 tramas/s). Es el modo recomendado para ver la UI
  sin hardware.

## Funcionalidad (resumen)

- Conexión real: lista de puertos + **Refrescar**, baudios/datos/paridad/stop/control
  de flujo, **Conectar / Desconectar**.
- **Simulación** obligatoria (interruptor).
- Vista de tramas con columnas **#, Hora (HH:MM:SS.mmm), Dir (TX/RX), Longitud,
  Hexadecimal, ASCII**, color verde para TX y azul para RX, fuente monoespaciada.
- Filtro por dirección (Todo / Solo TX / Solo RX) y **búsqueda** (resalta las
  coincidencias en hex/ASCII).
- **Pausar / Reanudar** (sin perder datos), **Limpiar**, **Guardar captura** (CSV
  con diálogo de destino) y campo **Enviar** (TX).
- Barra de estado: estado + **bytes RX**, **bytes TX**, **nº de tramas** y
  **tramas/s**.

## Notas específicas del stack

- **`serialport` v12** usa bindings N-API precompilados (`@serialport/bindings-cpp`),
  por lo que normalmente **no** hace falta `@electron/rebuild` para usarlo en
  Electron. Si en alguna plataforma no cargara el binario, el **modo simulación**
  y el resto de la UI siguen funcionando.
- El campo **Enviar** autodetecta el formato:
  - Pares hex separados por espacios (`01 03 00 0A`) o hex continuo de longitud par
    (`0103000A`) → se envían como bytes.
  - Cualquier otro texto → se envía como UTF-8.
- **Empaquetado** (fuera del alcance del contrato): se puede añadir
  `electron-builder` más adelante para generar un instalador; `pnpm build` solo
  compila los bundles.

## Captura de pantalla

Aspecto previsto: cabecera con la configuración de conexión y el interruptor de
simulación; tabla de tramas central con hex/ASCII en monoespaciada (TX en verde,
RX en azul); barra inferior con estado, contadores y controles (Pausar, Limpiar,
Guardar, Enviar), todo sobre fondo oscuro `#16181d`.
