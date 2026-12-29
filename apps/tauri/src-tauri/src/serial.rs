//! Backend del puerto serie.
//!
//! Este módulo contiene todo lo relacionado con el hardware serie y la comunicación
//! Rust ⇄ frontend: el estado compartido de la conexión, los comandos IPC invocables
//! desde JavaScript y el hilo de lectura que agrupa bytes en tramas y las emite como
//! eventos `rx-frame`.

// Importa los rasgos `Read`/`Write` de la biblioteca estándar para poder leer y escribir
// en el puerto como si fuera un flujo de E/S.
use std::io::{Read, Write};
// `AtomicBool` permite compartir una bandera booleana entre hilos sin bloquear, y
// `Ordering` define el orden de memoria de las operaciones atómicas.
use std::sync::atomic::{AtomicBool, Ordering};
// `Arc` (puntero con conteo de referencias) y `Mutex` (exclusión mutua) permiten
// compartir el manejador del puerto entre el hilo principal y el hilo lector.
use std::sync::{Arc, Mutex};
// `Duration` se usa para configurar el timeout de lectura del puerto.
use std::time::Duration;

// `Serialize`/`Deserialize` convierten los tipos a/desde JSON para cruzar la frontera IPC.
use serde::{Deserialize, Serialize};
// Tipos y funciones del crate `serialport`: enumeración de puertos y construcción del puerto.
use serialport::{
    available_ports, DataBits, FlowControl, Parity, SerialPort, SerialPortType, StopBits,
};
// Tipos de Tauri: `AppHandle` para emitir eventos, `Emitter` (rasgo con `emit`) y `State`
// para inyectar el estado gestionado en los comandos.
use tauri::{AppHandle, Emitter, State};

/// Estado compartido de la conexión serie, inyectado por Tauri en los comandos.
///
/// - `port` guarda el manejador **principal** del puerto, usado para **escribir** (TX).
///   Se envuelve en `Arc<Mutex<Option<..>>>` para poder compartirlo y sustituirlo de forma
///   segura; `None` significa "no hay puerto abierto".
/// - `stop` es una bandera atómica que le dice al hilo lector que debe terminar.
///   El hilo lector, además, usa su propio clon del puerto (`try_clone`) para **leer** sin
///   bloquear las escrituras.
#[derive(Default)]
pub struct AppState {
    port: Arc<Mutex<Option<Box<dyn SerialPort>>>>,
    stop: Arc<AtomicBool>,
}

/// Representación de un puerto disponible, tal como se devuelve al frontend.
#[derive(Serialize)]
pub struct PortInfo {
    /// Nombre del puerto (p. ej. `COM3` o `/dev/ttyUSB0`).
    name: String,
    /// Descripción legible (producto/fabricante) o `None` si no se conoce.
    description: Option<String>,
}

/// Parámetros de conexión que el frontend envía al abrir el puerto.
#[derive(Deserialize)]
pub struct SerialConfig {
    port_name: String,
    baud_rate: u32,
    data_bits: u8,
    parity: String,
    stop_bits: u8,
    flow_control: String,
}

/// Carga útil del evento `rx-frame`: únicamente los bytes de la trama recibida.
///
/// La hora y el índice los calcula el frontend, para que coincidan con los de la simulación.
#[derive(Serialize, Clone)]
struct RxFrame {
    data: Vec<u8>,
}

/// Comando IPC `list_ports`: devuelve los puertos serie disponibles en el sistema.
///
/// Mapea cada `SerialPortInfo` del crate `serialport` a un `PortInfo` con una descripción
/// legible (producto y fabricante para USB; etiqueta fija para Bluetooth/PCI).
#[tauri::command]
pub fn list_ports() -> Result<Vec<PortInfo>, String> {
    // Consulta los puertos del sistema; convierte el error a `String` para el frontend.
    let ports = available_ports().map_err(|e| e.to_string())?;
    // Transforma cada puerto en un `PortInfo` y recoge el resultado en un vector.
    Ok(ports
        .into_iter()
        .map(|p| {
            // Según el tipo de puerto, construye la descripción.
            let description = match p.port_type {
                // Puerto USB: une producto y fabricante si existen.
                SerialPortType::UsbPort(info) => {
                    let mut parts = Vec::new();
                    if let Some(product) = info.product {
                        parts.push(product);
                    }
                    if let Some(manufacturer) = info.manufacturer {
                        parts.push(manufacturer);
                    }
                    if parts.is_empty() {
                        None
                    } else {
                        Some(parts.join(" - "))
                    }
                }
                // Bluetooth y PCI solo reciben una etiqueta fija.
                SerialPortType::BluetoothPort => Some("Bluetooth".to_string()),
                SerialPortType::PciPort => Some("PCI".to_string()),
                // Tipo desconocido: sin descripción.
                SerialPortType::Unknown => None,
            };
            PortInfo {
                name: p.port_name,
                description,
            }
        })
        .collect())
}

/// Comando IPC `open_port`: abre un puerto serie y lanza el hilo de lectura.
///
/// Recibe el estado gestionado, un `AppHandle` (para emitir eventos desde el hilo) y la
/// configuración enviada por el frontend.
#[tauri::command]
pub fn open_port(state: State<AppState>, app: AppHandle, config: SerialConfig) -> Result<(), String> {
    // Cierra cualquier conexión previa antes de abrir una nueva.
    close_port_internal(&state);

    // Convierte los bits de datos (7 → Seven, cualquier otro → Eight).
    let data_bits = match config.data_bits {
        7 => DataBits::Seven,
        _ => DataBits::Eight,
    };
    // Convierte la paridad (solo se distingue par/impar; el resto es Ninguna).
    let parity = match config.parity.as_str() {
        "even" => Parity::Even,
        "odd" => Parity::Odd,
        _ => Parity::None,
    };
    // Convierte los bits de parada (2 → Two, cualquier otro → One).
    let stop_bits = match config.stop_bits {
        2 => StopBits::Two,
        _ => StopBits::One,
    };
    // Convierte el control de flujo (RTS-CTS → Hardware, XON-XOFF → Software, resto Ninguno).
    let flow_control = match config.flow_control.as_str() {
        "rts-cts" => FlowControl::Hardware,
        "xon-xoff" => FlowControl::Software,
        _ => FlowControl::None,
    };

    // Construye y abre el puerto encadenando todas las opciones; el timeout de 50 ms es la
    // base del "cierre de trama por silencio" que exige la especificación.
    let port = serialport::new(&config.port_name, config.baud_rate)
        .data_bits(data_bits)
        .parity(parity)
        .stop_bits(stop_bits)
        .flow_control(flow_control)
        .timeout(Duration::from_millis(50))
        .open()
        .map_err(|e| format!("No se pudo abrir {}: {}", config.port_name, e))?;

    // Clona el manejador: el original servirá para escribir, el clon para leer en el hilo.
    let reader = port.try_clone().map_err(|e| e.to_string())?;

    // Guarda el manejador de escritura en el estado compartido.
    *state.port.lock().unwrap() = Some(port);
    // Reinicia la bandera de parada para que el nuevo hilo de lectura pueda ejecutarse.
    state.stop.store(false, Ordering::Relaxed);

    // Clona la bandera de parada para pasársela (por valor) al hilo.
    let stop_flag = state.stop.clone();
    // Lanza el hilo de lectura en segundo plano con el clon del puerto, el manejador de la
    // app (para emitir eventos) y la bandera de parada.
    std::thread::spawn(move || {
        read_loop(reader, app, stop_flag);
    });

    Ok(())
}

/// Comando IPC `close_port`: cierra la conexión actual.
#[tauri::command]
pub fn close_port(state: State<AppState>) -> Result<(), String> {
    // Señala la parada y libera el manejador (el hilo lector termina en ≤ 50 ms).
    close_port_internal(&state);
    Ok(())
}

/// Comando IPC `send_data`: escribe bytes (TX) en el puerto abierto y devuelve cuántos escribió.
#[tauri::command]
pub fn send_data(state: State<AppState>, data: Vec<u8>) -> Result<usize, String> {
    // Bloquea el manejador del puerto mientras se escribe.
    let mut guard = state.port.lock().unwrap();
    // Obtiene el puerto, o devuelve error si no hay ninguno abierto.
    let port = guard
        .as_mut()
        .ok_or_else(|| "El puerto no está abierto".to_string())?;
    // Escribe todos los bytes (TX) y propaga el error si ocurre.
    port.write_all(&data).map_err(|e| e.to_string())?;
    // Fuerza el vaciado del buffer para que los bytes salgan de inmediato.
    port.flush().map_err(|e| e.to_string())?;
    // Devuelve la cantidad de bytes escritos.
    Ok(data.len())
}

/// Helper interno: detiene el hilo lector y libera el manejador del puerto.
fn close_port_internal(state: &AppState) {
    // Pone la bandera de parada a `true` para que el bucle de lectura salga.
    state.stop.store(true, Ordering::Relaxed);
    // Sustituye el manejador por `None`, cerrando así el puerto.
    *state.port.lock().unwrap() = None;
}

/// Bucle de lectura ejecutado en un hilo dedicado.
///
/// Agrupa bytes en tramas usando un delimitador de salto de línea (`\n`) **o** un silencio de
/// 50 ms (el timeout de lectura), según la especificación, y emite cada trama como evento
/// `rx-frame`.
fn read_loop(mut reader: Box<dyn SerialPort>, app: AppHandle, stop: Arc<AtomicBool>) {
    // Buffer temporal donde el puerto deja los bytes leídos en cada iteración.
    let mut buf = [0u8; 1024];
    // Acumulador de bytes de la trama en construcción.
    let mut frame: Vec<u8> = Vec::new();

    loop {
        // Si se pidió cerrar el puerto, abandona el bucle.
        if stop.load(Ordering::Relaxed) {
            break;
        }

        // Intenta leer del puerto (bloquea como máximo el timeout de 50 ms).
        match reader.read(&mut buf) {
            // Llegaron bytes: se añaden al acumulador de la trama.
            Ok(n) if n > 0 => {
                frame.extend_from_slice(&buf[..n]);
                // Mientras haya un salto de línea en el acumulador, se cierra una trama.
                while let Some(pos) = frame.iter().position(|&b| b == b'\n') {
                    // Extrae hasta el `\n` inclusive (formando una trama completa).
                    let mut part: Vec<u8> = frame.drain(..=pos).collect();
                    // Elimina los `\r`/`\n` finales para que no formen parte de la trama.
                    trim_crlf(&mut part);
                    // Emite la trama solo si contiene bytes.
                    if !part.is_empty() {
                        let _ = app.emit("rx-frame", RxFrame { data: part });
                    }
                }
            }
            // Sin datos (timeout) o error: se cierra la trama pendiente por silencio.
            _ => {
                if !frame.is_empty() {
                    // Saca los bytes acumulados y los emite como una trama completa.
                    let data = std::mem::take(&mut frame);
                    let _ = app.emit("rx-frame", RxFrame { data });
                }
            }
        }
    }
}

/// Elimina los caracteres de fin de línea (`\n` o `\r`) del final de un vector de bytes.
fn trim_crlf(bytes: &mut Vec<u8>) {
    // Mientras el último byte sea un salto de línea o retorno de carro, lo retira.
    while bytes.last() == Some(&b'\n') || bytes.last() == Some(&b'\r') {
        bytes.pop();
    }
}
