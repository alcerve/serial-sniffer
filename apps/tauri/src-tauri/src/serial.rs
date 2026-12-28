use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serialport::{
    available_ports, DataBits, FlowControl, Parity, SerialPort, SerialPortType, StopBits,
};
use tauri::{AppHandle, Emitter, State};

/// Estado compartido de la conexión serie.
///
/// `port` guarda el manejador principal (usado para escribir), mientras que el
/// hilo lector usa un clon (`try_clone`) para leer sin bloquear la escritura.
#[derive(Default)]
pub struct AppState {
    port: Arc<Mutex<Option<Box<dyn SerialPort>>>>,
    stop: Arc<AtomicBool>,
}

#[derive(Serialize)]
pub struct PortInfo {
    name: String,
    description: Option<String>,
}

#[derive(Deserialize)]
pub struct SerialConfig {
    port_name: String,
    baud_rate: u32,
    data_bits: u8,
    parity: String,
    stop_bits: u8,
    flow_control: String,
}

#[derive(Serialize, Clone)]
struct RxFrame {
    data: Vec<u8>,
}

#[tauri::command]
pub fn list_ports() -> Result<Vec<PortInfo>, String> {
    let ports = available_ports().map_err(|e| e.to_string())?;
    Ok(ports
        .into_iter()
        .map(|p| {
            let description = match p.port_type {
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
                SerialPortType::BluetoothPort => Some("Bluetooth".to_string()),
                SerialPortType::PciPort => Some("PCI".to_string()),
                SerialPortType::Unknown => None,
            };
            PortInfo {
                name: p.port_name,
                description,
            }
        })
        .collect())
}

#[tauri::command]
pub fn open_port(state: State<AppState>, app: AppHandle, config: SerialConfig) -> Result<(), String> {
    // Cierra cualquier conexión previa antes de abrir una nueva.
    close_port_internal(&state);

    let data_bits = match config.data_bits {
        7 => DataBits::Seven,
        _ => DataBits::Eight,
    };
    let parity = match config.parity.as_str() {
        "even" => Parity::Even,
        "odd" => Parity::Odd,
        _ => Parity::None,
    };
    let stop_bits = match config.stop_bits {
        2 => StopBits::Two,
        _ => StopBits::One,
    };
    let flow_control = match config.flow_control.as_str() {
        "rts-cts" => FlowControl::Hardware,
        "xon-xoff" => FlowControl::Software,
        _ => FlowControl::None,
    };

    let port = serialport::new(&config.port_name, config.baud_rate)
        .data_bits(data_bits)
        .parity(parity)
        .stop_bits(stop_bits)
        .flow_control(flow_control)
        .timeout(Duration::from_millis(50))
        .open()
        .map_err(|e| format!("No se pudo abrir {}: {}", config.port_name, e))?;

    let reader = port.try_clone().map_err(|e| e.to_string())?;

    *state.port.lock().unwrap() = Some(port);
    state.stop.store(false, Ordering::Relaxed);

    let stop_flag = state.stop.clone();
    std::thread::spawn(move || {
        read_loop(reader, app, stop_flag);
    });

    Ok(())
}

#[tauri::command]
pub fn close_port(state: State<AppState>) -> Result<(), String> {
    close_port_internal(&state);
    Ok(())
}

#[tauri::command]
pub fn send_data(state: State<AppState>, data: Vec<u8>) -> Result<usize, String> {
    let mut guard = state.port.lock().unwrap();
    let port = guard
        .as_mut()
        .ok_or_else(|| "El puerto no está abierto".to_string())?;
    port.write_all(&data).map_err(|e| e.to_string())?;
    port.flush().map_err(|e| e.to_string())?;
    Ok(data.len())
}

fn close_port_internal(state: &AppState) {
    state.stop.store(true, Ordering::Relaxed);
    *state.port.lock().unwrap() = None;
}

/// Bucle de lectura en un hilo dedicado.
///
/// Agrupa bytes en tramas usando un delimitador de salto de línea (`\n`) o un
/// silencio de 50 ms (el timeout de lectura), según la especificación.
fn read_loop(mut reader: Box<dyn SerialPort>, app: AppHandle, stop: Arc<AtomicBool>) {
    let mut buf = [0u8; 1024];
    let mut frame: Vec<u8> = Vec::new();

    loop {
        if stop.load(Ordering::Relaxed) {
            break;
        }

        match reader.read(&mut buf) {
            Ok(n) if n > 0 => {
                frame.extend_from_slice(&buf[..n]);
                while let Some(pos) = frame.iter().position(|&b| b == b'\n') {
                    let mut part: Vec<u8> = frame.drain(..=pos).collect();
                    trim_crlf(&mut part);
                    if !part.is_empty() {
                        let _ = app.emit("rx-frame", RxFrame { data: part });
                    }
                }
            }
            _ => {
                // Timeout (silencio) o error: se cierra la trama pendiente.
                if !frame.is_empty() {
                    let data = std::mem::take(&mut frame);
                    let _ = app.emit("rx-frame", RxFrame { data });
                }
            }
        }
    }
}

fn trim_crlf(bytes: &mut Vec<u8>) {
    while bytes.last() == Some(&b'\n') || bytes.last() == Some(&b'\r') {
        bytes.pop();
    }
}
