# Serial Frame Sniffer

Monitor de **tramas de puerto serie** (sniffer MITM + análisis de protocolo) implementado en
**4 stacks distintos**, con la **misma funcionalidad** en cada uno, para poder **comparar el
diseño gráfico y la experiencia de uso** de cada tecnología sobre una base idéntica.

> Objetivo a medio plazo: ponerse "en medio" entre un programa y un dispositivo serie, capturar
> las tramas en ambos sentidos (TX/RX) con marca de tiempo y, después, **analizar qué protocolo
> se está usando**.

## Lanzador rápido (Windows)

Doble clic en **`lanzar.bat`** (raíz del proyecto) y elige la aplicación que quieras ver. Se encarga
de instalar las dependencias la primera vez y de arrancar cada app:

```
1. C# / Avalonia        ->  dotnet run
2. Python / PySide6     ->  venv + pip install + python main.py
3. Tauri (Rust + web)   ->  npm install + npm run tauri dev
4. Electron             ->  npm install + npm run dev
```

La primera ejecución de cada app tarda más (descarga de paquetes); las siguientes son rápidas.

## Las 4 aplicaciones

Cada aplicación está en `apps/<nombre>` y cumple la misma [especificación común](docs/ESPECIFICACION.md).

| # | Stack | Carpeta | Interfaz | Cómo ejecutar |
|---|-------|---------|----------|----------------|
| 1 | **C# / .NET 6 + Avalonia** | [`apps/csharp-avalonia`](apps/csharp-avalonia) | XAML (Fluent) | ver `apps/csharp-avalonia/README.md` |
| 2 | **Python + PySide6 (Qt)** | [`apps/python-pyside6`](apps/python-pyside6) | Qt Widgets + QSS | ver `apps/python-pyside6/README.md` |
| 3 | **Tauri (Rust + web)** | [`apps/tauri`](apps/tauri) | HTML/CSS/JS | ver `apps/tauri/README.md` |
| 4 | **Electron + TypeScript** | [`apps/electron`](apps/electron) | HTML/CSS/JS | ver `apps/electron/README.md` |

## Estructura del repositorio

```
serial-sniffer/
├── README.md              ← este archivo
├── BITACORA.md            ← bitácora de versiones y mejoras
├── docs/
│   └── ESPECIFICACION.md  ← especificación común (contrato funcional y de diseño)
└── apps/
    ├── csharp-avalonia/
    ├── python-pyside6/
    ├── tauri/
    └── electron/
```

## Estado

- [x] Esqueleto del repositorio y especificación común
- [x] Aplicación C# / Avalonia
- [x] Aplicación Python / PySide6
- [x] Aplicación Tauri
- [x] Aplicación Electron

## Licencia

Privado por ahora. Se añadirá una licencia cuando se decida.
