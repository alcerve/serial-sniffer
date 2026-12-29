//! Script de build de Cargo.
//!
//! Se ejecuta antes de compilar el crate. `tauri_build::build()` lee `tauri.conf.json`,
//! incrusta el icono y los recursos de Windows, y genera los esquemas de capabilities en
//! `src-tauri/gen/schemas/`.

/// Función principal del script de build.
fn main() {
    // Ejecuta el build de Tauri (recursos de Windows + esquemas + variables de entorno).
    tauri_build::build()
}
