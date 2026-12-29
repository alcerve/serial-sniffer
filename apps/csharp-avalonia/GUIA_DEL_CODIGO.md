# Guía del código — Serial Frame Sniffer (C# / .NET 6 + Avalonia)

> Documento de orientación para entender el código fuente de esta app. No sustituye a
> `README.md` (requisitos y compilación) ni a `docs/ESPECIFICACION.md` (el contrato
> funcional común a las 4 apps). Aquí se explica **cómo está organizado el código** y
> **cómo fluyen los datos** de un extremo a otro.

## 1. Propósito de la aplicación

Es un **monitor de tramas de puerto serie** con dos modos de trabajo:

- **Puerto real:** abre un puerto serie, agrupa los bytes entrantes en tramas (RX) y
  permite enviar datos (TX).
- **Simulación:** genera tramas sintéticas (Modbus RTU y NMEA) sin hardware, para ver y
  comparar el diseño gráfico.

La UI muestra una tabla con cada trama (`#`, `Hora`, `Dir`, `Longitud`, `Hexadecimal`,
`ASCII`), filtros por dirección y búsqueda, controles (pausar/limpiar/guardar/enviar) y
una barra de estado con contadores.

## 2. Árbol de ficheros

```
apps/csharp-avalonia/
├── SerialFrameSniffer.csproj   # Proyecto .NET 6 (net6.0) + dependencias NuGet
├── Program.cs                  # Punto de entrada y configuración de Avalonia
├── App.axaml                   # Recursos globales: tema Fluent oscuro
├── App.axaml.cs                # Clase Application (carga XAML y crea la ventana)
├── MainWindow.axaml            # UI de la ventana principal (XAML)
├── MainWindow.axaml.cs         # Lógica de la ventana principal (código-behind)
├── app.manifest                # DPI awareness (Windows)
├── Models/
│   └── FrameRecord.cs          # Modelo de una trama (índice, hora, hex, ascii…)
├── Services/
│   ├── SerialPortService.cs    # Puerto serie real + ensamblado de tramas
│   ├── SimulationService.cs    # Generador de tramas sintéticas
│   └── FrameEventArgs.cs       # Payload del evento de trama
└── Converters/
    └── DirectionBrushConverter.cs  # Color TX (verde) / RX (azul)
```

## 3. Qué hace cada fichero

### `Program.cs`
Punto de entrada. Configura el `AppBuilder` de Avalonia (plataforma, fuente Inter, trazas)
y arranca el ciclo de vida de escritorio clásico (`StartWithClassicDesktopLifetime`).

### `App.axaml` + `App.axaml.cs`
La clase `App` hereda de `Application`. En `Initialize()` carga `App.axaml`, que fija el
tema **Fluent oscuro** (`RequestedThemeVariant="Dark"`). En
`OnFrameworkInitializationCompleted()` asigna `MainWindow` como ventana principal.

### `MainWindow.axaml` + `MainWindow.axaml.cs`
El corazón de la UI. El XAML define el layout en 3 zonas y enlaza los eventos de los
controles (`Click`, `Checked`, `SelectionChanged`, `TextChanged`…) a métodos del
código-behind. El código-behind mantiene el estado (conectado/simulación/pausa),
coordina los servicios y actualiza la lista de tramas y la barra de estado.

### `Models/FrameRecord.cs`
Modelo inmutable de una trama. Guarda `Index`, `Timestamp`, `Direction`, `Length` y las
cadenas ya formateadas `Hex` y `Ascii`. El método factoría `Create(...)` convierte un
`byte[]` en esas representaciones (hex separado por espacios; ASCII con `.` para no
imprimibles).

### `Services/FrameEventArgs.cs`
Argumento de evento que transporta una trama (bytes + hora + dirección) entre los
servicios y la ventana.

### `Services/SerialPortService.cs`
Envuelve `System.IO.Ports.SerialPort`. Acumula los bytes recibidos en un búfer y los
convierte en tramas mediante un **delimitador** (por defecto `\n`) y/o un **tiempo de
silencio** (50 ms). Expone los eventos `FrameReceived` y `ErrorOccurred`, y el método
`Send` para escribir y registrar tramas TX.

### `Services/SimulationService.cs`
Genera tramas TX/RX cada ~200 ms usando un `Timer`. Alterna entre peticiones/respuestas
**Modbus RTU** (con CRC16 real) y sentencias **NMEA** `$GPGGA`/`$GNRMC` (con checksum XOR
real).

### `Converters/DirectionBrushConverter.cs`
Convierte el booleano "es TX" en un pincel de color (verde para TX, azul para RX), usado
por la columna `Dir` de la tabla.

## 4. Flujo de datos (captura → delimitación de tramas → vista)

### 4.1. Captura (puerto real)

1. El usuario pulsa **Conectar** → `MainWindow.OnConnectClick` lee los parámetros de los
   desplegables y llama a `SerialPortService.Open(...)`.
2. `SerialPortService.Open` crea un `SerialPort`, suscribe `DataReceived`/`ErrorReceived`
   y abre el puerto.
3. Cuando llegan bytes, `SerialPortService.OnDataReceived` lee `BytesToRead`, los añade al
   búfer interno y llama a `DrainDelimitedFrames()`.

### 4.2. Delimitación de tramas

- `DrainDelimitedFrames()` busca el delimitador (`\n`) en el búfer; cada vez que lo
  encuentra extrae la trama anterior y lanza el evento `FrameReceived`.
- En paralelo, cada dato recibido reinicia un `Timer` de silencio (`RestartSilenceTimer`).
  Si transcurren 50 ms sin bytes, `OnSilenceElapsed` vacía el búfer restante como una
  trama más (cierre por silencio, según el §3 del contrato).

### 4.3. Captura (simulación)

`SimulationService.Start()` arranca un `Timer` de 200 ms. En cada `tick`, `OnTick` genera
una trama TX (par) o RX (impar) y lanza el mismo evento `FrameReceived`.

### 4.4. De evento a vista

1. Ambos servicios lanzan `FrameReceived` **en un hilo secundario**.
2. `MainWindow.OnFrameReceived` hace `Dispatcher.UIThread.Post(...)` para ejecutar
   `AddFrame` en el hilo de la UI (obligatorio para tocar controles).
3. `AddFrame`:
   - Actualiza los contadores de bytes/tramas.
   - Crea un `FrameRecord` (formatea hex/ASCII).
   - Lo añade a la lista maestra `_allFrames`.
   - Si no está pausado y supera el filtro, lo añade a `_visibleFrames`
     (la colección observable enlazada al `ListBox`) y solicita auto-scroll.
4. El `ListBox` renderiza cada `FrameRecord` con su `DataTemplate` (6 columnas); la
   columna `Dir` se colorea con `DirectionBrushConverter`.

### 4.5. Filtros, pausa y limpieza

- **Filtro de dirección + búsqueda:** `MatchesFilter(record)` decide si una trama se ve.
  Al cambiar cualquiera de los dos, `RebuildVisible()` reconstruye `_visibleFrames` desde
  `_allFrames`.
- **Pausa:** `AddFrame` deja de añadir a `_visibleFrames`, pero sigue acumulando en
  `_allFrames` (sin pérdida de datos). Al **Reanudar** se reconstruye la vista.
- **Limpiar:** vacía ambas listas y reinicia contadores.

### 4.6. Envío (TX)

`OnSendClick` interpreta el texto (`ParseSendData`): si son bytes hexadecimales los
convierte a `byte[]`; si no, usa el texto en ASCII. En simulación añade la trama TX
directamente; en puerto real llama a `SerialPortService.Send`, que escribe y registra la
trama TX.

## 5. Notas de diseño relevantes para entender el código

- **Sin MVVM completo:** se usa código-behind con controles nombrados (`x:Name`) y una
  `ObservableCollection` enlazada al `ListBox`. Suficiente para una app de este tamaño.
- **`ListBox` en lugar de `DataGrid`:** da control total sobre colores y fuente
  monoespaciada; la cabecera es un `Grid` con las mismas anchuras que las filas.
- **Hilos:** el puerto serie y los temporizadores trabajan en hilos del pool; todo cambio
  de UI pasa por `Dispatcher.UIThread.Post`.
- **Traducción UI / código:** los textos visibles están en español; los identificadores,
  los nombres de fichero y los literales técnicos se mantienen en inglés.
