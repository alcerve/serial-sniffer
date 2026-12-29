// ===========================================================================
// Serial Frame Sniffer — Frontend (TypeScript)
// ---------------------------------------------------------------------------
// Contiene TODA la lógica de la interfaz: estado de la captura, render de la
// tabla de tramas, filtros, modo simulación, conexión al puerto serie (vía
// comandos IPC), envío TX y controles (pausar/limpiar/guardar).
//
// Comunicación con Rust:
//   - `invoke("<comando>", { ... })`  → llama a un #[tauri::command] del backend.
//   - `listen("rx-frame", ...)`       → se suscribe al evento que emite el hilo
//                                       lector de Rust con cada trama RX.
// ===========================================================================

// Importa `invoke` para llamar a los comandos de Rust desde el frontend.
import { invoke } from "@tauri-apps/api/core";
// Importa `listen` para suscribirse a los eventos emitidos desde Rust.
import { listen } from "@tauri-apps/api/event";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

// Forma de un puerto serie devuelto por el comando `list_ports`.
interface PortInfo {
  // Nombre del puerto (p. ej. "COM3").
  name: string;
  // Descripción legible (producto/fabricante) o null si no la hay.
  description: string | null;
}

// Parámetros de conexión que se envían al comando `open_port`.
interface SerialConfig {
  port_name: string;
  baud_rate: number;
  data_bits: number;
  parity: string;
  stop_bits: number;
  flow_control: string;
}

// Dirección de una trama: transmitida (TX) o recibida (RX).
type Direction = "TX" | "RX";

// Una trama capturada, tal como se muestra en la tabla.
interface Frame {
  // Índice consecutivo (columna #).
  id: number;
  // Marca de tiempo en milisegundos (epoch), base para calcular `time`.
  timestamp: number;
  // Hora ya formateada como HH:MM:SS.mmm.
  time: string;
  // Dirección de la trama (TX/RX).
  dir: Direction;
  // Bytes de la trama.
  bytes: number[];
}

// ---------------------------------------------------------------------------
// Disponibilidad de Tauri (permite previsualizar el diseño en un navegador)
// ---------------------------------------------------------------------------

// Detecta si el frontend corre dentro del WebView de Tauri (true) o en un navegador
// normal (false). Así el modo simulación puede previsualizarse sin backend.
const isTauri: boolean =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// ---------------------------------------------------------------------------
// Referencias al DOM
// ---------------------------------------------------------------------------

// Helper genérico: obtiene un elemento por su `id` y lo tipa.
function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

// Desplegable con los puertos serie disponibles.
const portSelect = el<HTMLSelectElement>("port-select");
// Desplegable de baudios.
const baudSelect = el<HTMLSelectElement>("baud-select");
// Desplegable de bits de datos (7/8).
const dataBitsSelect = el<HTMLSelectElement>("databits-select");
// Desplegable de paridad.
const paritySelect = el<HTMLSelectElement>("parity-select");
// Desplegable de bits de parada.
const stopBitsSelect = el<HTMLSelectElement>("stopbits-select");
// Desplegable de control de flujo.
const flowSelect = el<HTMLSelectElement>("flow-select");
// Botón "Refrescar" (recarga la lista de puertos).
const refreshButton = el<HTMLButtonElement>("refresh-button");
// Botón "Conectar"/"Desconectar".
const connectButton = el<HTMLButtonElement>("connect-button");
// Interruptor del modo simulación.
const simulateToggle = el<HTMLInputElement>("simulate-toggle");
// Cuerpo de la tabla donde se insertan las filas de tramas.
const frameBody = el<HTMLTableSectionElement>("frame-body");
// Contenedor con scroll de la tabla (para detectar el auto-scroll).
const frameContainer = el<HTMLDivElement>("frame-container");
// Filtro por dirección (todo/solo TX/solo RX).
const directionFilter = el<HTMLSelectElement>("direction-filter");
// Campo de búsqueda (texto o hex).
const searchInput = el<HTMLInputElement>("search-input");
// Botón "Pausar"/"Reanudar".
const pauseButton = el<HTMLButtonElement>("pause-button");
// Botón "Limpiar".
const clearButton = el<HTMLButtonElement>("clear-button");
// Botón "Guardar".
const saveButton = el<HTMLButtonElement>("save-button");
// Campo de texto para enviar TX.
const sendInput = el<HTMLInputElement>("send-input");
// Botón "Enviar".
const sendButton = el<HTMLButtonElement>("send-button");
// Texto de estado de la barra inferior.
const statusText = el<HTMLSpanElement>("status-text");
// Punto de color que indica el estado.
const statusDot = el<HTMLSpanElement>("status-dot");
// Contador de bytes RX.
const bytesRxEl = el<HTMLSpanElement>("bytes-rx");
// Contador de bytes TX.
const bytesTxEl = el<HTMLSpanElement>("bytes-tx");
// Contador de nº de tramas.
const framesCountEl = el<HTMLSpanElement>("frames-count");

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

// Lista completa de tramas capturadas (se mantiene aunque la vista esté filtrada/pausada).
let frames: Frame[] = [];
// Total de bytes recibidos (RX).
let bytesRx = 0;
// Total de bytes transmitidos (TX).
let bytesTx = 0;
// Indica si hay un puerto real abierto.
let connected = false;
// Indica si el modo simulación está activo.
let simulating = false;
// Indica si la captura está pausada (se siguen guardando datos, no se pintan).
let paused = false;
// Indica si el auto-scroll al final está habilitado (se desactiva al subir manualmente).
let autoScroll = true;
// Identificador del temporizador de la simulación (null si está parada).
let simTimer: number | null = null;
// Contador de "ticks" de la simulación, usado para alternar TX/RX y tipos de trama.
let simTick = 0;

// ---------------------------------------------------------------------------
// Utilidades de formato
// ---------------------------------------------------------------------------

// Rellena un número con ceros a la izquierda hasta 2 dígitos (para horas/min/seg).
function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

// Rellena un número con ceros a la izquierda hasta 3 dígitos (para milisegundos).
function pad3(n: number): string {
  return n.toString().padStart(3, "0");
}

// Formatea una marca de tiempo (ms) como "HH:MM:SS.mmm".
function formatTime(ts: number): string {
  // Crea un objeto Date a partir de la marca de tiempo.
  const d = new Date(ts);
  // Concatena horas:minutos:segundos y milisegundos, con el punto separador.
  return (
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}` +
    `.${pad3(d.getMilliseconds())}`
  );
}

// Convierte una lista de bytes a su representación hexadecimal ("01 03 ..."), en mayúsculas.
function bytesToHex(bytes: number[]): string {
  return bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
}

// Convierte una lista de bytes a ASCII visible; los no imprimibles se muestran como ".".
function bytesToAscii(bytes: number[]): string {
  return bytes
    .map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : "."))
    .join("");
}

// Formatea un número con separador de miles en locale español (para los contadores).
function fmt(n: number): string {
  return n.toLocaleString("es-ES");
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

// Decide si una trama debe mostrarse según el filtro de dirección y la búsqueda activos.
function matchesFilter(frame: Frame): boolean {
  // Lee el valor del filtro de dirección.
  const dir = directionFilter.value;
  // Si el filtro es "solo TX" y la trama no es TX, la descarta.
  if (dir === "tx" && frame.dir !== "TX") return false;
  // Si el filtro es "solo RX" y la trama no es RX, la descarta.
  if (dir === "rx" && frame.dir !== "RX") return false;

  // Normaliza el texto de búsqueda (sin espacios y en minúsculas).
  const q = searchInput.value.trim().toLowerCase();
  // Solo aplica la búsqueda si hay texto escrito.
  if (q) {
    // Representaciones hex y ASCII de la trama en minúsculas.
    const hex = bytesToHex(frame.bytes).toLowerCase();
    const ascii = bytesToAscii(frame.bytes).toLowerCase();
    // Descarta la trama si el texto no aparece ni en hex ni en ASCII.
    if (!hex.includes(q) && !ascii.includes(q)) return false;
  }
  // Si superó todos los filtros, se muestra.
  return true;
}

// ---------------------------------------------------------------------------
// Render de la tabla
// ---------------------------------------------------------------------------

// Añade una fila a la tabla para una trama dada.
function appendRow(frame: Frame): void {
  // Crea el elemento <tr> de la fila.
  const tr = document.createElement("tr");
  // Aplica una clase CSS según la dirección (TX o RX) para colorearla.
  tr.className = frame.dir === "TX" ? "dir-tx" : "dir-rx";

  // Celda del índice (#).
  const tdIdx = document.createElement("td");
  tdIdx.className = "col-idx";
  tdIdx.textContent = String(frame.id);

  // Celda de la hora.
  const tdTime = document.createElement("td");
  tdTime.className = "col-time";
  tdTime.textContent = frame.time;

  // Celda de la dirección (TX/RX) con su clase de color.
  const tdDir = document.createElement("td");
  tdDir.className = "col-dir " + (frame.dir === "TX" ? "badge-tx" : "badge-rx");
  tdDir.textContent = frame.dir;

  // Celda de la longitud (nº de bytes).
  const tdLen = document.createElement("td");
  tdLen.className = "col-len";
  tdLen.textContent = String(frame.bytes.length);

  // Celda del hexadecimal.
  const tdHex = document.createElement("td");
  tdHex.className = "col-hex";
  tdHex.textContent = bytesToHex(frame.bytes);

  // Celda del ASCII.
  const tdAscii = document.createElement("td");
  tdAscii.className = "col-ascii";
  tdAscii.textContent = bytesToAscii(frame.bytes);

  // Añade todas las celdas a la fila y la fila al cuerpo de la tabla.
  tr.append(tdIdx, tdTime, tdDir, tdLen, tdHex, tdAscii);
  frameBody.appendChild(tr);
}

// Reconstruye toda la tabla a partir de la lista `frames`, aplicando los filtros.
function renderAll(): void {
  // Vacía la tabla.
  frameBody.innerHTML = "";
  // Recorre todas las tramas acumuladas.
  for (const frame of frames) {
    // Solo pinta las que pasan el filtro actual.
    if (matchesFilter(frame)) appendRow(frame);
  }
  // Si el auto-scroll está activo, baja al final.
  if (autoScroll) scrollToBottom();
}

// Baja el contenedor de la tabla hasta el final (para seguir las tramas nuevas).
function scrollToBottom(): void {
  frameContainer.scrollTop = frameContainer.scrollHeight;
}

// ---------------------------------------------------------------------------
// Alta de tramas y contadores
// ---------------------------------------------------------------------------

// Registra una trama nueva, actualiza contadores y (si procede) la pinta en la tabla.
function addFrame(dir: Direction, bytes: number[]): void {
  // Ignora tramas vacías.
  if (bytes.length === 0) return;
  // Captura la hora actual una sola vez (para timestamp y texto).
  const ts = Date.now();
  // Construye el objeto Frame con índice consecutivo.
  const frame: Frame = {
    id: frames.length + 1,
    timestamp: ts,
    time: formatTime(ts),
    dir,
    bytes,
  };
  // Añade la trama a la lista completa.
  frames.push(frame);

  // Suma los bytes al contador correspondiente (RX o TX).
  if (dir === "RX") bytesRx += bytes.length;
  else bytesTx += bytes.length;
  // Refresca los contadores de la barra de estado.
  updateCounters();

  // Si no está pausado y la trama pasa los filtros, la pinta.
  if (!paused && matchesFilter(frame)) {
    appendRow(frame);
    // Y baja al final si el auto-scroll está activo.
    if (autoScroll) scrollToBottom();
  }
}

// Actualiza los tres contadores visibles en la barra de estado.
function updateCounters(): void {
  bytesRxEl.textContent = fmt(bytesRx);
  bytesTxEl.textContent = fmt(bytesTx);
  framesCountEl.textContent = fmt(frames.length);
}

// Actualiza el texto y el color del punto de estado según el modo actual.
function updateStatus(): void {
  if (simulating) {
    // En simulación: indica "Simulando" (y "PAUSADO" si está pausado).
    statusText.textContent = paused ? "Simulando · PAUSADO" : "Simulando";
    statusDot.className = "status-dot dot-sim";
  } else if (connected) {
    // Conectado a un puerto real: muestra el nombre del puerto.
    statusText.textContent = `Conectado a ${portSelect.value}`;
    statusDot.className = "status-dot dot-on";
  } else {
    // Sin conexión.
    statusText.textContent = "Desconectado";
    statusDot.className = "status-dot dot-off";
  }
}

// ---------------------------------------------------------------------------
// Modo simulación
// ---------------------------------------------------------------------------

// Petición Modbus de ejemplo (TX).
const MODBUS_TX = [0x01, 0x03, 0x00, 0x00, 0x00, 0x0a, 0xc5, 0xcd];
// Respuesta Modbus de ejemplo (RX).
const MODBUS_RX = [0x01, 0x03, 0x02, 0x00, 0x64, 0xb8, 0x53];
// Frase NMEA GGA de ejemplo (RX).
const NMEA_GGA = "$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47\r\n";
// Frase NMEA RMC de ejemplo (RX).
const NMEA_RMC = "$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A\r\n";

// Convierte una cadena en sus bytes UTF-8 (para tramas de texto).
function textBytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

// Genera una trama sintética por "tick" de la simulación (se llama cada 200 ms).
function generateSimFrame(): void {
  // Avanza el contador de ticks.
  simTick++;
  // En ticks impares genera una trama TX; en pares, una RX.
  if (simTick % 2 === 1) {
    // Trama TX (petición Modbus o comando AT).
    if (simTick % 5 === 0) {
      // Ocasionalmente un comando AT de texto.
      addFrame("TX", textBytes("AT+STATUS?\r\n"));
    } else {
      // Normalmente la petición Modbus.
      addFrame("TX", [...MODBUS_TX]);
    }
  } else {
    // Trama RX (respuesta Modbus o frase NMEA).
    if (simTick % 4 === 0) {
      // Cada 4 ticks, una frase NMEA GGA.
      addFrame("RX", textBytes(NMEA_GGA));
    } else if (simTick % 10 === 0) {
      // Cada 10 ticks, una frase NMEA RMC.
      addFrame("RX", textBytes(NMEA_RMC));
    } else {
      // El resto, respuesta Modbus.
      addFrame("RX", [...MODBUS_RX]);
    }
  }
}

// Activa el modo simulación.
function startSimulation(): void {
  // Si había un puerto real abierto, lo desconecta primero (la simulación no usa hardware).
  if (connected) void disconnectPort();
  // Marca el estado como "simulando".
  simulating = true;
  // Reinicia el contador de ticks.
  simTick = 0;
  // Deshabilita los controles de conexión real mientras se simula.
  setConnectionControlsEnabled(false);
  // Lanza un temporizador que genera una trama cada 200 ms.
  simTimer = window.setInterval(generateSimFrame, 200);
  // Refresca la barra de estado.
  updateStatus();
}

// Desactiva el modo simulación.
function stopSimulation(): void {
  // Marca el estado como "no simulando".
  simulating = false;
  // Si hay un temporizador activo, lo detiene.
  if (simTimer !== null) {
    window.clearInterval(simTimer);
    simTimer = null;
  }
  // Rehabilita los controles de conexión real.
  setConnectionControlsEnabled(true);
  // Refresca la barra de estado.
  updateStatus();
}

// ---------------------------------------------------------------------------
// Conexión serie real
// ---------------------------------------------------------------------------

// Habilita o deshabilita TODOS los controles de conexión (puerto, parámetros, conectar).
function setConnectionControlsEnabled(enabled: boolean): void {
  // Lista de controles de configuración que se ven afectados.
  const controls: (HTMLSelectElement | HTMLButtonElement)[] = [
    portSelect,
    baudSelect,
    dataBitsSelect,
    paritySelect,
    stopBitsSelect,
    flowSelect,
    refreshButton,
  ];
  // Aplica el estado `disabled` a cada control de la lista.
  for (const c of controls) c.disabled = !enabled;
  // Aplica también al botón Conectar/Desconectar.
  connectButton.disabled = !enabled;
}

// Refresca la lista de puertos disponibles llamando al comando `list_ports`.
async function refreshPorts(): Promise<void> {
  // Vacía el desplegable actual.
  portSelect.innerHTML = "";
  // Si no corre dentro de Tauri (navegador), muestra un aviso y termina.
  if (!isTauri) {
    addPortOption("", "(sin Tauri — modo web)");
    return;
  }
  try {
    // Llama al comando Rust `list_ports` y espera la lista de puertos.
    const ports = await invoke<PortInfo[]>("list_ports");
    // Si no hay puertos, lo indica.
    if (ports.length === 0) {
      addPortOption("", "(ningún puerto disponible)");
      return;
    }
    // Rellena el desplegable con cada puerto y su descripción (si existe).
    for (const p of ports) {
      const label = p.description ? `${p.name} — ${p.description}` : p.name;
      addPortOption(p.name, label);
    }
  } catch (err) {
    // Si el comando falla, muestra el error dentro del propio desplegable.
    addPortOption("", `(error: ${String(err)})`);
  }
}

// Añade una opción al desplegable de puertos.
function addPortOption(value: string, label: string): void {
  // Crea el elemento <option>.
  const opt = document.createElement("option");
  // Asigna su valor (el nombre del puerto) y su texto visible.
  opt.value = value;
  opt.textContent = label;
  // Lo añade al desplegable.
  portSelect.appendChild(opt);
}

// Abre el puerto real con la configuración seleccionada.
async function connectPort(): Promise<void> {
  // Lee el puerto elegido.
  const portName = portSelect.value;
  // Si no se eligió ninguno, avisa y no hace nada.
  if (!portName) {
    statusText.textContent = "Selecciona un puerto";
    return;
  }
  // Construye el objeto de configuración a partir de los desplegables.
  const config: SerialConfig = {
    port_name: portName,
    baud_rate: Number(baudSelect.value),
    data_bits: Number(dataBitsSelect.value),
    parity: paritySelect.value,
    stop_bits: Number(stopBitsSelect.value),
    flow_control: flowSelect.value,
  };
  try {
    // Llama al comando Rust `open_port` pasándole la configuración.
    await invoke("open_port", { config });
    // Marca como conectado y cambia el texto del botón.
    connected = true;
    connectButton.textContent = "Desconectar";
    // Deshabilita los parámetros para que no cambien a mitad de conexión.
    setParamsEnabled(false);
    // Refresca la barra de estado.
    updateStatus();
  } catch (err) {
    // Si falla la apertura, muestra el error.
    statusText.textContent = `Error: ${String(err)}`;
  }
}

// Cierra el puerto real (si lo hay).
async function disconnectPort(): Promise<void> {
  // Solo invoca el comando Rust si corre dentro de Tauri.
  if (isTauri) {
    try {
      // Llama al comando Rust `close_port`.
      await invoke("close_port");
    } catch {
      // Ignora cualquier error al cerrar (lo importante es restablecer el estado local).
      /* ignorar */
    }
  }
  // Restablece el estado local.
  connected = false;
  connectButton.textContent = "Conectar";
  // Rehabilita los parámetros de conexión.
  setParamsEnabled(true);
  // Refresca la barra de estado.
  updateStatus();
}

// Habilita o deshabilita solo los PARÁMETROS (no el botón Conectar) mientras hay conexión.
function setParamsEnabled(enabled: boolean): void {
  // Lista de controles de configuración afectados.
  const controls: (HTMLSelectElement | HTMLButtonElement)[] = [
    portSelect,
    baudSelect,
    dataBitsSelect,
    paritySelect,
    stopBitsSelect,
    flowSelect,
    refreshButton,
  ];
  // Aplica el estado `disabled` a cada uno.
  for (const c of controls) c.disabled = !enabled;
}

// ---------------------------------------------------------------------------
// Envío TX
// ---------------------------------------------------------------------------

// Interpreta el texto del campo Enviar como bytes hex o como texto UTF-8 (+CRLF).
function parseTxInput(text: string): number[] {
  // Quita espacios en los extremos.
  const trimmed = text.trim();
  // Si está vacío, no hay nada que enviar.
  if (trimmed.length === 0) return [];

  // Heurística: si son únicamente dígitos hex y espacios, se interpreta como hex.
  const hexClean = trimmed.replace(/\s+/g, "");
  const looksHex = /^[0-9a-fA-F]+$/.test(hexClean) && /^[0-9a-fA-F ]+$/.test(trimmed);
  // Si parece hex y tiene un nº par de dígitos, lo parsea byte a byte.
  if (looksHex && hexClean.length > 0 && hexClean.length % 2 === 0) {
    const bytes: number[] = [];
    // Recorre los dígitos de dos en dos y convierte cada par a un byte.
    for (let i = 0; i < hexClean.length; i += 2) {
      bytes.push(parseInt(hexClean.slice(i, i + 2), 16));
    }
    return bytes;
  }

  // Modo texto: bytes UTF-8 + terminador CRLF (para que cierre trama en el receptor).
  const bytes = Array.from(new TextEncoder().encode(trimmed));
  bytes.push(0x0d, 0x0a);
  return bytes;
}

// Gestiona el envío TX: envía por el puerto (si está abierto) y registra la trama.
async function onSend(): Promise<void> {
  // Convierte el texto del campo Enviar en bytes.
  const bytes = parseTxInput(sendInput.value);
  // Si no hay bytes, no hace nada.
  if (bytes.length === 0) return;

  // Si hay puerto abierto y no se está simulando, envía los bytes por hardware.
  if (connected && isTauri && !simulating) {
    try {
      // Llama al comando Rust `send_data` con los bytes.
      await invoke<number>("send_data", { data: bytes });
    } catch (err) {
      // Si falla el envío, muestra el error y no registra la trama.
      statusText.textContent = `Error TX: ${String(err)}`;
      return;
    }
  }
  // Registra la trama TX en la vista (tanto en modo real como en simulación).
  addFrame("TX", bytes);
  // Vacía el campo de entrada.
  sendInput.value = "";
}

// ---------------------------------------------------------------------------
// Controles (pausar / limpiar / guardar)
// ---------------------------------------------------------------------------

// Alterna la pausa de la captura.
function togglePause(): void {
  // Invierte el estado de pausa.
  paused = !paused;
  // Actualiza el texto del botón según el nuevo estado.
  pauseButton.textContent = paused ? "Reanudar" : "Pausar";
  // Al reanudar, repinta toda la tabla (incluidas las tramas acumuladas en pausa).
  if (!paused) {
    renderAll();
  }
  // Refresca la barra de estado (muestra "PAUSADO" si corresponde).
  updateStatus();
}

// Limpia la captura: borra tramas y pone contadores a cero.
function clearFrames(): void {
  // Vacía la lista de tramas.
  frames = [];
  // Reinicia los contadores.
  bytesRx = 0;
  bytesTx = 0;
  // Vacía la tabla.
  frameBody.innerHTML = "";
  // Refresca los contadores visibles.
  updateCounters();
}

// Descarga la captura actual como un archivo CSV.
function saveCapture(): void {
  // Cabecera del CSV.
  const header = "#,Hora,Dir,Longitud,Hexadecimal,ASCII";
  // Genera una línea por trama, citando hex y ASCII entre comillas.
  const lines = frames.map((f) =>
    [
      f.id,
      f.time,
      f.dir,
      f.bytes.length,
      `"${bytesToHex(f.bytes)}"`,
      `"${bytesToAscii(f.bytes)}"`,
    ].join(","),
  );
  // Une cabecera y líneas en un único texto terminado en salto de línea.
  const content = header + "\n" + lines.join("\n") + "\n";

  // Crea un Blob con el contenido en formato CSV UTF-8.
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  // Genera una URL temporal para descargar el Blob.
  const url = URL.createObjectURL(blob);
  // Crea un enlace oculto para disparar la descarga.
  const a = document.createElement("a");
  // Obtiene la fecha/hora actual para el nombre del fichero.
  const d = new Date();
  // Compone una marca de tiempo "YYYYMMDD_HHMMSS".
  const stamp =
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  // Asigna la URL y el nombre del archivo a descargar.
  a.href = url;
  a.download = `captura_${stamp}.csv`;
  // Dispara el clic para iniciar la descarga.
  a.click();
  // Libera la URL temporal.
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Auto-scroll inteligente
// ---------------------------------------------------------------------------

// Se ejecuta al hacer scroll en la tabla; decide si el auto-scroll sigue activo.
function handleScroll(): void {
  // Alias corto del contenedor.
  const c = frameContainer;
  // El auto-scroll sigue activo solo si el usuario está cerca del final.
  autoScroll = c.scrollTop + c.clientHeight >= c.scrollHeight - 4;
}

// ---------------------------------------------------------------------------
// Cableado de eventos
// ---------------------------------------------------------------------------

// Botón Refrescar: recarga la lista de puertos.
refreshButton.addEventListener("click", () => void refreshPorts());
// Botón Conectar/Desconectar: actúa según el estado actual.
connectButton.addEventListener("click", () => {
  if (connected) void disconnectPort();
  else void connectPort();
});
// Interruptor de simulación: activa o desactiva el modo demo.
simulateToggle.addEventListener("change", () => {
  if (simulateToggle.checked) startSimulation();
  else stopSimulation();
});
// Filtro de dirección: repinta la tabla.
directionFilter.addEventListener("change", renderAll);
// Campo de búsqueda: repinta la tabla en cada pulsación.
searchInput.addEventListener("input", renderAll);
// Botón Pausar/Reanudar.
pauseButton.addEventListener("click", togglePause);
// Botón Limpiar.
clearButton.addEventListener("click", clearFrames);
// Botón Guardar.
saveButton.addEventListener("click", saveCapture);
// Botón Enviar.
sendButton.addEventListener("click", () => void onSend());
// Campo Enviar: al pulsar Enter también se envía.
sendInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") void onSend();
});
// Contenedor de la tabla: detecta el scroll manual para desactivar el auto-scroll.
frameContainer.addEventListener("scroll", handleScroll);

// Si corre dentro de Tauri, se suscribe al evento `rx-frame` emitido por Rust.
if (isTauri) {
  // Cada evento trae `{ data: number[] }`; se registra como trama RX.
  listen<{ data: number[] }>("rx-frame", (event) => {
    addFrame("RX", event.payload.data);
  }).catch((err) => console.error("No se pudo suscribir a rx-frame:", err));
}

// ---------------------------------------------------------------------------
// Inicialización
// ---------------------------------------------------------------------------

// Configuración inicial al cargar la página.
function init(): void {
  // Carga la lista de puertos.
  void refreshPorts();
  // Pinta el estado inicial.
  updateStatus();
  // Pinta los contadores iniciales (todos a cero).
  updateCounters();
}

// Ejecuta la inicialización.
init();
