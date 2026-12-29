// Configuración de Vite (bundler del frontend).
//
// Importa la función `defineConfig` que proporciona autocompletado y validación de tipos.
import { defineConfig } from "vite";

// Tauri espera un puerto fijo y un directorio de salida `dist` (ver tauri.conf.json).
// Exporta la configuración de Vite como objeto.
export default defineConfig({
  // Evita que Vite borre la terminal en cada arranque (útil durante `tauri dev`).
  clearScreen: false,
  // Configuración del servidor de desarrollo.
  server: {
    // Puerto fijo que `tauri.conf.json` referencia en `devUrl`.
    port: 1420,
    // Si el puerto está ocupado, falla en lugar de elegir otro (Tauri lo necesita fijo).
    strictPort: true,
    // Vigila los cambios del frontend ignorando `src-tauri` (código Rust): durante la
    // compilación, cargo reescribe `target/` y el watcher de Vite chocaría con ficheros
    // bloqueados (error EBUSY) y tumbaría el dev server.
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  // Configuración de la compilación de producción.
  build: {
    // Nivel de JavaScript al que se transpila el código.
    target: "es2021",
    // Carpeta de salida (coincide con `frontendDist: "../dist"` de Tauri).
    outDir: "dist",
    // Vacia la carpeta de salida antes de cada build.
    emptyOutDir: true,
    // Minificador utilizado (esbuild).
    minify: "esbuild",
    // No genera sourcemaps en producción.
    sourcemap: false,
  },
});
