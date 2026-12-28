mod serial;

use serial::AppState;
use serial::{close_port, list_ports, open_port, send_data};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            list_ports,
            open_port,
            close_port,
            send_data
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
