//! Librería principal de la aplicación Tauri.
//!
//! Este módulo declara el submódulo `serial`, reexporta los elementos necesarios y define la
//! función `run()` que ensambla el runtime de Tauri: registra el estado compartido y los
//! comandos IPC, y arranca la aplicación con el contexto generado desde `tauri.conf.json`.

// Declara el módulo `serial` (implementado en `serial.rs`).
mod serial;

// Importa el estado compartido que se inyectará en los comandos.
use serial::AppState;
// Importa las cuatro funciones-comando que se registrarán en el handler de IPC.
use serial::{close_port, list_ports, open_port, send_data};

// En plataformas móviles, el punto de entrada se genera de forma distinta.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Punto de entrada de la librería: construye y ejecuta la aplicación.
pub fn run() {
    // Crea el builder de Tauri y encadena su configuración.
    tauri::Builder::default()
        // Registra `AppState` como estado gestionado (accesible en los comandos).
        .manage(AppState::default())
        // Registra los comandos IPC que el frontend podrá invocar con `invoke`.
        .invoke_handler(tauri::generate_handler![
            list_ports,
            open_port,
            close_port,
            send_data
        ])
        // Arranca el runtime usando el contexto embebido desde `tauri.conf.json`.
        .run(tauri::generate_context!())
        // Finaliza el proceso si el runtime no pudo iniciarse.
        .expect("error while running tauri application");
}
