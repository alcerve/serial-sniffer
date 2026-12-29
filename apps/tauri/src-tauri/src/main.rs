//! Punto de entrada del binario (el `.exe` final).
//!
//! Solo se encarga de delegar en la función `run()` de la librería
//! (`serial_frame_sniffer_lib`), que contiene toda la lógica de arranque.

// En release (sin `debug_assertions`), oculta la consola de Windows para que solo se vea la
// ventana de la aplicación.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// Función principal del proceso: arranca la aplicación.
fn main() {
    // Llama al punto de entrada de la librería.
    serial_frame_sniffer_lib::run()
}
