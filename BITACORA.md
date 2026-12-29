# Bitácora del proyecto

Registro cronológico de **versiones, mejoras y decisiones** del proyecto `serial-sniffer`.
Cada cambio relevante se anota aquí, con la versión y la fecha (formato `AAAA-MM-DD`).

## Cómo añadir una mejora

1. Incrementa la versión al inicio de esta bitácora (sección **Última versión**).
2. Añade una entrada nueva al final de la lista, con fecha y autor.
3. Referencia la app o el área afectada (`apps/...`, `docs/...`, raíz).

---

## v0.5.0 — 2026-12-29 — Documentación profunda + arreglos

**Autor:** lead (agente) + subagentes

- `GUIA_DEL_CODIGO.md` por app (C#, Python, Tauri, Electron): propósito, árbol de ficheros y flujo de datos.
- Comentarios de bloque y línea a línea en todo el código (en español), sin tocar la lógica.
- Arreglo Tauri: `vite.config.ts` ignora `src-tauri` en el watcher (evita el error EBUSY) y `tauri.conf.json` usa `npm` (antes `pnpm`) para ser coherente con el lanzador.
- Arreglo `lanzar.bat` (Python): recrea el venv e instala PySide6 si falta.
- Verificación: `dotnet build` 0/0 (C#), `py_compile` OK (Python), typecheck exit 0 (Electron), `cargo check` + `tsc` exit 0 (Tauri).

---

## v0.4.0 — 2026-12-29 — Publicado en GitHub

**Autor:** lead (agente)

- Repositorio creado y publicado: <https://github.com/alcerve/serial-sniffer> (público).
- Rama `main` con todo el historial (4 aplicaciones + documentación + lanzador).

---

## v0.3.0 — 2026-12-29 — Lanzador de doble clic

**Autor:** lead (agente)

- `lanzar.bat` en la raíz: menú para arrancar cualquiera de las 4 apps con doble clic.
- Se encarga de instalar dependencias la primera vez (nuget/pip/npm) y de arrancar la app elegida.
- `README.md` actualizado con la sección "Lanzador rápido (Windows)".

---

## v0.2.0 — 2026-12-29 — Implementación de las 4 aplicaciones

**Autor:** lead (agente) + subagentes (app-csharp, app-python, app-tauri, app-electron)

- `apps/csharp-avalonia/` — C#/.NET 6 + Avalonia 11 (UI XAML, puerto real + simulación).
- `apps/python-pyside6/` — Python + PySide6 (Qt Widgets + QSS, pyserial + simulación).
- `apps/tauri/` — Tauri v2 (Rust `serialport` + frontend Vite/TS).
- `apps/electron/` — Electron + TypeScript (electron-vite + serialport).
- Cada app con su propio `README.md` (instalación, ejecución, estructura).
- Verificación parcial: `cargo check` OK (Tauri), typecheck TS OK (Electron/Tauri),
  lógica y módulos core verificados (C# y Python). El build de UI queda pendiente de
  una pasada sin las restricciones del sandbox DSH.

---

## v0.1.0 — 2026-12-28 — Esqueleto inicial

**Autor:** lead (agente)

- Creación del repositorio y de la estructura de carpetas.
- `README.md` con la visión del proyecto y la tabla de las 4 aplicaciones.
- `docs/ESPECIFICACION.md` con la **especificación común** (funcionalidad y diseño idénticos).
- `.gitignore` para .NET, Python, Node, Rust y Tauri.
- Inicio de esta bitácora.

**Pendiente:** implementar las 4 aplicaciones en `apps/`.
