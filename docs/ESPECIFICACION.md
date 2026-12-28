# Especificación común — Serial Frame Sniffer v1.0

> **Este documento es el contrato.** Las 4 aplicaciones (`csharp-avalonia`, `python-pyside6`,
> `tauri`, `electron`) deben implementar **exactamente la misma funcionalidad** y un **diseño
> visual equivalente**, para que la comparación entre tecnologías sea justa.
>
> La interfaz de usuario (textos visibles) va en **español**. El **código, los identificadores y
> los literales técnicos** van en **inglés**.

## 1. Propósito

Monitor de tramas de un puerto serie con dos modos de trabajo:

- **Puerto real:** abre un puerto serie, lee bytes entrantes (RX) y permite enviar (TX).
- **Simulación (demo):** genera tramas sintéticas en ambos sentidos, sin hardware, para poder
  ver y comparar el diseño gráfico de la aplicación.

## 2. Requisitos funcionales (idénticos en las 4 apps)

### 2.1. Conexión

- Lista desplegable de **puertos disponibles**, con botón **Refrescar**.
- Parámetros configurables:
  - **Baudios:** 9600, 19200, 38400, 57600, 115200, 230400 (por defecto 115200).
  - **Bits de datos:** 7 u 8 (por defecto 8).
  - **Paridad:** Ninguna / Par / Impar (por defecto Ninguna).
  - **Bits de parada:** 1 o 2 (por defecto 1).
  - **Control de flujo:** Ninguno / RTS-CTS / XON-XOFF (por defecto Ninguno).
- Botón **Conectar** / **Desconectar** que cambia de texto y estado.
- Un **interruptor "Simulación"** que activa el modo demo (ver §4).

### 2.2. Vista de tramas

- Una lista/tabla con columnas: **#** (índice), **Hora** (`HH:MM:SS.mmm`), **Dir** (`TX` / `RX`),
  **Longitud** (bytes), **Hexadecimal** y **ASCII**.
- Los bytes se muestran en **hex** (separados por espacio) y su **ASCII** (los no imprimibles como `.`).
- Color diferenciado por dirección: **TX** en un color (p. ej. verde) y **RX** en otro (p. ej. azul).
- Fuente **monoespaciada** para las columnas hex/ASCII.
- Auto-scroll al final (salvo que el usuario haya subido manualmente).

### 2.3. Filtros

- Filtro por dirección: **Todo / Solo TX / Solo RX**.
- Campo de **búsqueda** de texto/hex que resalta (o filtra) las filas coincidentes.

### 2.4. Controles

- **Pausar / Reanudar** la captura (sin perder datos).
- **Limpiar** la vista.
- **Guardar captura** a fichero (formato texto/CSV) con diálogo de destino.

### 2.5. Barra de estado

- Estado de conexión: **Conectado** / **Desconectado** (y a qué puerto).
- Contadores: **bytes RX**, **bytes TX**, **nº de tramas**.
- (Opcional) velocidad en tramas/segundo.

### 2.6. Envío (TX)

- Campo de texto + botón **Enviar** que transmite el texto (o bytes hex) por el puerto.
- En modo simulación, "enviar" añade una trama TX a la vista.

## 3. Definición de "trama" (v1)

Una **trama** es un grupo de bytes delimitado por:

1. Un **delimitador configurable** (por defecto salto de línea `\n` o `\r\n`), **o**
2. Un **timeout de silencio** (por defecto 50 ms): si no llegan bytes en ese tiempo, se cierra la trama.

Cada trama capturada incrementa el contador de tramas y produce una fila en la vista.

## 4. Modo simulación (obligatorio)

- Genera tramas sintéticas **TX** y **RX** de forma periódica (p. ej. 5 tramas/segundo) con datos
  realistas tipo Modbus/NMEA, por ejemplo:

  ```
  TX  01 03 00 00 00 0A C5 CD
  RX  01 03 02 00 64 B8 53
  ```

- Debe poder **pausarse/limpiarse/guardarse** igual que el puerto real.
- Es la forma principal de **comparar el diseño** sin dispositivo conectado.

## 5. Diseño de UI (común y elegante)

- **Tema oscuro por defecto** (con opción de tema claro, si es sencillo).
- **Layout en 3 zonas:**
  1. **Superior:** configuración de conexión + botones.
  2. **Central:** vista de tramas (ocupa casi todo).
  3. **Inferior:** barra de estado + controles (pausar/limpiar/guardar).
- Título de ventana: **"Serial Frame Sniffer"**.
- Paleta coherente: fondo oscuro (`#1e1e1e`-ish), acentos discretos, colores TX/RX diferenciados,
  tipografía limpia, espaciado generoso, bordes suaves.
- Debe verse **profesional y "moderna"**: esta es la razón de hacer 4 versiones.

## 6. Convenciones por stack

| Carpeta | Stack | Target / versión mínima |
|---|---|---|
| `apps/csharp-avalonia` | C# + Avalonia | **net6.0** + Avalonia 11 |
| `apps/python-pyside6` | Python + PySide6 | Python 3.12, PySide6 en venv propio |
| `apps/tauri` | Tauri v2 (Rust + web) | Rust 1.100, Node 24 |
| `apps/electron` | Electron + TypeScript | Node 24, Vite |

## 7. Criterios de aceptación / verificación

Cada app debe:

1. **Compilar/arrancar** con las instrucciones de su propio `README.md`.
2. Mostrar el **modo simulación funcionando** (tramas TX/RX apareciendo).
3. Permitir **conectar/desconectar**, **pausar/limpiar/guardar**.
4. Cumplir el **layout y estilo** de la §5.

## 8. Documentación exigida por app

Cada subdirectorio `apps/<nombre>` debe incluir su propio `README.md` con:

- Requisitos e instalación de dependencias.
- Cómo **ejecutar** (y cómo **compilar** si aplica).
- Estructura del código (breve).
- Capturas de pantalla (si se pueden generar) o descripción del aspecto.
- Notas específicas del stack.

---

*Este documento se actualiza en la bitácora cada vez que cambie el contrato funcional.*
