# Serial Frame Sniffer — C# / .NET 6 + Avalonia

Implementación en **C# / .NET 6** con **Avalonia 11** del contrato común
`docs/ESPECIFICACION.md` (Serial Frame Sniffer v1.0). Misma funcionalidad y diseño
equivalente al resto de versiones del proyecto.

## Requisitos

- **.NET SDK 6.0** (probado con 6.0.428; no requiere .NET 8).
- Windows, Linux o macOS con sesión gráfica de escritorio.
- Conexión a internet **la primera vez** para restaurar los paquetes NuGet.

Paquetes NuGet fijados en `SerialFrameSniffer.csproj`:

| Paquete | Versión | Uso |
|---|---|---|
| Avalonia | 11.0.10 | Núcleo del framework UI |
| Avalonia.Desktop | 11.0.10 | Soporte de escritorio |
| Avalonia.Themes.Fluent | 11.0.10 | Tema Fluent (oscuro por defecto) |
| Avalonia.Fonts.Inter | 11.0.10 | Fuente Inter |
| System.IO.Ports | 6.0.0 | Acceso a puertos serie |

## Compilar

```powershell
dotnet build
```

## Ejecutar

```powershell
dotnet run
```

> La aplicación es de escritorio (`WinExe`) y abre una ventana. En un entorno
> **headless** (sin sesión gráfica) `dotnet run` no mostrará la ventana de forma
> interactiva; la **compilación** es la verificación principal en ese caso.

## Estructura del código

```
apps/csharp-avalonia/
├── SerialFrameSniffer.csproj   # proyecto .NET 6 (net6.0)
├── Program.cs                  # punto de entrada + BuildAvaloniaApp()
├── App.axaml / App.axaml.cs    # Application, tema Fluent oscuro
├── MainWindow.axaml            # UI (XAML)
├── MainWindow.axaml.cs         # lógica de la ventana (código-behind)
├── app.manifest                # DPI awareness (Windows)
├── Models/
│   └── FrameRecord.cs          # modelo de una trama (hex / ascii / …)
├── Services/
│   ├── SerialPortService.cs    # SerialPort + ensamblado de tramas
│   ├── SimulationService.cs    # generador de tramas sintéticas
│   └── FrameEventArgs.cs       # payload del evento de trama
└── Converters/
    └── DirectionBrushConverter.cs  # color TX (verde) / RX (azul)
```

## Funcionalidad

- **Conexión serie real:** lista de puertos + botón *Refrescar*; baudios (9600–230400),
  bits de datos (7/8), paridad (Ninguna/Par/Impar), bits de parada (1/2), control de
  flujo (Ninguno/RTS-CTS/XON-XOFF); botón **Conectar**/**Desconectar**.
- **Modo Simulación (obligatorio):** interruptor que genera tramas TX/RX sintéticas
  tipo Modbus RTU y NMEA cada ~200 ms (5 tramas/segundo), para ver la UI sin hardware.
- **Vista de tramas:** columnas #, Hora (`HH:MM:SS.mmm`), Dir (TX/RX), Longitud,
  Hexadecimal y ASCII; TX en verde, RX en azul; hex/ASCII con fuente monoespaciada;
  auto-scroll al final.
- **Filtros:** por dirección (Todo / Solo TX / Solo RX) y búsqueda de texto/hex.
- **Controles:** Pausar/Reanudar, Limpiar, Guardar captura (CSV) y campo **Enviar**.
- **Barra de estado:** estado de conexión + contadores (bytes RX, bytes TX, nº de tramas).

## Notas / decisiones de diseño

- Se usa **`ListBox` con plantilla** en lugar de `Avalonia.Controls.DataGrid`: evita un
  paquete adicional y da control total sobre colores y fuente monoespaciada. La cabecera
  de columnas es un `Grid` propio alineado con la misma anchura de columnas.
- La **búsqueda filtra** filas (no solo resalta): se muestra la fila si el texto aparece
  en el campo hexadecimal o en el ASCII (sin distinguir mayúsculas).
- **Pausar** congela la vista pero sigue leyendo en segundo plano (sin pérdida de datos);
  al **Reanudar** se reconstruye la vista con todo lo capturado durante la pausa.
- El campo **Enviar** interpreta la entrada como **hex** si son bytes hexadecimales
  separados por espacios (o una única cadena hex de longitud par, con o sin prefijo
  `0x`), y como **texto ASCII** en caso contrario.
- El ensamblado de tramas usa salto de línea (`\n`) como delimitador y un silencio de
  50 ms para cerrar la trama actual, tal y como describe el §3 del contrato.
