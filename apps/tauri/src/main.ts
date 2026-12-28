import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

interface PortInfo {
  name: string;
  description: string | null;
}

interface SerialConfig {
  port_name: string;
  baud_rate: number;
  data_bits: number;
  parity: string;
  stop_bits: number;
  flow_control: string;
}

type Direction = "TX" | "RX";

interface Frame {
  id: number;
  timestamp: number;
  time: string;
  dir: Direction;
  bytes: number[];
}

// ---------------------------------------------------------------------------
// Disponibilidad de Tauri (permite previsualizar el diseño en un navegador)
// ---------------------------------------------------------------------------

const isTauri: boolean =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// ---------------------------------------------------------------------------
// Referencias al DOM
// ---------------------------------------------------------------------------

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const portSelect = el<HTMLSelectElement>("port-select");
const baudSelect = el<HTMLSelectElement>("baud-select");
const dataBitsSelect = el<HTMLSelectElement>("databits-select");
const paritySelect = el<HTMLSelectElement>("parity-select");
const stopBitsSelect = el<HTMLSelectElement>("stopbits-select");
const flowSelect = el<HTMLSelectElement>("flow-select");
const refreshButton = el<HTMLButtonElement>("refresh-button");
const connectButton = el<HTMLButtonElement>("connect-button");
const simulateToggle = el<HTMLInputElement>("simulate-toggle");
const frameBody = el<HTMLTableSectionElement>("frame-body");
const frameContainer = el<HTMLDivElement>("frame-container");
const directionFilter = el<HTMLSelectElement>("direction-filter");
const searchInput = el<HTMLInputElement>("search-input");
const pauseButton = el<HTMLButtonElement>("pause-button");
const clearButton = el<HTMLButtonElement>("clear-button");
const saveButton = el<HTMLButtonElement>("save-button");
const sendInput = el<HTMLInputElement>("send-input");
const sendButton = el<HTMLButtonElement>("send-button");
const statusText = el<HTMLSpanElement>("status-text");
const statusDot = el<HTMLSpanElement>("status-dot");
const bytesRxEl = el<HTMLSpanElement>("bytes-rx");
const bytesTxEl = el<HTMLSpanElement>("bytes-tx");
const framesCountEl = el<HTMLSpanElement>("frames-count");

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

let frames: Frame[] = [];
let bytesRx = 0;
let bytesTx = 0;
let connected = false;
let simulating = false;
let paused = false;
let autoScroll = true;
let simTimer: number | null = null;
let simTick = 0;

// ---------------------------------------------------------------------------
// Utilidades de formato
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

function pad3(n: number): string {
  return n.toString().padStart(3, "0");
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return (
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}` +
    `.${pad3(d.getMilliseconds())}`
  );
}

function bytesToHex(bytes: number[]): string {
  return bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
}

function bytesToAscii(bytes: number[]): string {
  return bytes
    .map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : "."))
    .join("");
}

function fmt(n: number): string {
  return n.toLocaleString("es-ES");
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

function matchesFilter(frame: Frame): boolean {
  const dir = directionFilter.value;
  if (dir === "tx" && frame.dir !== "TX") return false;
  if (dir === "rx" && frame.dir !== "RX") return false;

  const q = searchInput.value.trim().toLowerCase();
  if (q) {
    const hex = bytesToHex(frame.bytes).toLowerCase();
    const ascii = bytesToAscii(frame.bytes).toLowerCase();
    if (!hex.includes(q) && !ascii.includes(q)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Render de la tabla
// ---------------------------------------------------------------------------

function appendRow(frame: Frame): void {
  const tr = document.createElement("tr");
  tr.className = frame.dir === "TX" ? "dir-tx" : "dir-rx";

  const tdIdx = document.createElement("td");
  tdIdx.className = "col-idx";
  tdIdx.textContent = String(frame.id);

  const tdTime = document.createElement("td");
  tdTime.className = "col-time";
  tdTime.textContent = frame.time;

  const tdDir = document.createElement("td");
  tdDir.className = "col-dir " + (frame.dir === "TX" ? "badge-tx" : "badge-rx");
  tdDir.textContent = frame.dir;

  const tdLen = document.createElement("td");
  tdLen.className = "col-len";
  tdLen.textContent = String(frame.bytes.length);

  const tdHex = document.createElement("td");
  tdHex.className = "col-hex";
  tdHex.textContent = bytesToHex(frame.bytes);

  const tdAscii = document.createElement("td");
  tdAscii.className = "col-ascii";
  tdAscii.textContent = bytesToAscii(frame.bytes);

  tr.append(tdIdx, tdTime, tdDir, tdLen, tdHex, tdAscii);
  frameBody.appendChild(tr);
}

function renderAll(): void {
  frameBody.innerHTML = "";
  for (const frame of frames) {
    if (matchesFilter(frame)) appendRow(frame);
  }
  if (autoScroll) scrollToBottom();
}

function scrollToBottom(): void {
  frameContainer.scrollTop = frameContainer.scrollHeight;
}

// ---------------------------------------------------------------------------
// Alta de tramas y contadores
// ---------------------------------------------------------------------------

function addFrame(dir: Direction, bytes: number[]): void {
  if (bytes.length === 0) return;
  const ts = Date.now();
  const frame: Frame = {
    id: frames.length + 1,
    timestamp: ts,
    time: formatTime(ts),
    dir,
    bytes,
  };
  frames.push(frame);

  if (dir === "RX") bytesRx += bytes.length;
  else bytesTx += bytes.length;
  updateCounters();

  if (!paused && matchesFilter(frame)) {
    appendRow(frame);
    if (autoScroll) scrollToBottom();
  }
}

function updateCounters(): void {
  bytesRxEl.textContent = fmt(bytesRx);
  bytesTxEl.textContent = fmt(bytesTx);
  framesCountEl.textContent = fmt(frames.length);
}

function updateStatus(): void {
  if (simulating) {
    statusText.textContent = paused ? "Simulando · PAUSADO" : "Simulando";
    statusDot.className = "status-dot dot-sim";
  } else if (connected) {
    statusText.textContent = `Conectado a ${portSelect.value}`;
    statusDot.className = "status-dot dot-on";
  } else {
    statusText.textContent = "Desconectado";
    statusDot.className = "status-dot dot-off";
  }
}

// ---------------------------------------------------------------------------
// Modo simulación
// ---------------------------------------------------------------------------

const MODBUS_TX = [0x01, 0x03, 0x00, 0x00, 0x00, 0x0a, 0xc5, 0xcd];
const MODBUS_RX = [0x01, 0x03, 0x02, 0x00, 0x64, 0xb8, 0x53];
const NMEA_GGA = "$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47\r\n";
const NMEA_RMC = "$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A\r\n";

function textBytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function generateSimFrame(): void {
  simTick++;
  if (simTick % 2 === 1) {
    // Trama TX (petición Modbus o comando NMEA)
    if (simTick % 5 === 0) {
      addFrame("TX", textBytes("AT+STATUS?\r\n"));
    } else {
      addFrame("TX", [...MODBUS_TX]);
    }
  } else {
    // Trama RX (respuesta Modbus o frase NMEA)
    if (simTick % 4 === 0) {
      addFrame("RX", textBytes(NMEA_GGA));
    } else if (simTick % 10 === 0) {
      addFrame("RX", textBytes(NMEA_RMC));
    } else {
      addFrame("RX", [...MODBUS_RX]);
    }
  }
}

function startSimulation(): void {
  if (connected) void disconnectPort();
  simulating = true;
  simTick = 0;
  setConnectionControlsEnabled(false);
  simTimer = window.setInterval(generateSimFrame, 200);
  updateStatus();
}

function stopSimulation(): void {
  simulating = false;
  if (simTimer !== null) {
    window.clearInterval(simTimer);
    simTimer = null;
  }
  setConnectionControlsEnabled(true);
  updateStatus();
}

// ---------------------------------------------------------------------------
// Conexión serie real
// ---------------------------------------------------------------------------

function setConnectionControlsEnabled(enabled: boolean): void {
  const controls: (HTMLSelectElement | HTMLButtonElement)[] = [
    portSelect,
    baudSelect,
    dataBitsSelect,
    paritySelect,
    stopBitsSelect,
    flowSelect,
    refreshButton,
  ];
  for (const c of controls) c.disabled = !enabled;
  connectButton.disabled = !enabled;
}

async function refreshPorts(): Promise<void> {
  portSelect.innerHTML = "";
  if (!isTauri) {
    addPortOption("", "(sin Tauri — modo web)");
    return;
  }
  try {
    const ports = await invoke<PortInfo[]>("list_ports");
    if (ports.length === 0) {
      addPortOption("", "(ningún puerto disponible)");
      return;
    }
    for (const p of ports) {
      const label = p.description ? `${p.name} — ${p.description}` : p.name;
      addPortOption(p.name, label);
    }
  } catch (err) {
    addPortOption("", `(error: ${String(err)})`);
  }
}

function addPortOption(value: string, label: string): void {
  const opt = document.createElement("option");
  opt.value = value;
  opt.textContent = label;
  portSelect.appendChild(opt);
}

async function connectPort(): Promise<void> {
  const portName = portSelect.value;
  if (!portName) {
    statusText.textContent = "Selecciona un puerto";
    return;
  }
  const config: SerialConfig = {
    port_name: portName,
    baud_rate: Number(baudSelect.value),
    data_bits: Number(dataBitsSelect.value),
    parity: paritySelect.value,
    stop_bits: Number(stopBitsSelect.value),
    flow_control: flowSelect.value,
  };
  try {
    await invoke("open_port", { config });
    connected = true;
    connectButton.textContent = "Desconectar";
    setParamsEnabled(false);
    updateStatus();
  } catch (err) {
    statusText.textContent = `Error: ${String(err)}`;
  }
}

async function disconnectPort(): Promise<void> {
  if (isTauri) {
    try {
      await invoke("close_port");
    } catch {
      /* ignorar */
    }
  }
  connected = false;
  connectButton.textContent = "Conectar";
  setParamsEnabled(true);
  updateStatus();
}

function setParamsEnabled(enabled: boolean): void {
  const controls: (HTMLSelectElement | HTMLButtonElement)[] = [
    portSelect,
    baudSelect,
    dataBitsSelect,
    paritySelect,
    stopBitsSelect,
    flowSelect,
    refreshButton,
  ];
  for (const c of controls) c.disabled = !enabled;
}

// ---------------------------------------------------------------------------
// Envío TX
// ---------------------------------------------------------------------------

function parseTxInput(text: string): number[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [];

  // Heurística: si son únicamente dígitos hex y espacios, se interpreta como hex.
  const hexClean = trimmed.replace(/\s+/g, "");
  const looksHex = /^[0-9a-fA-F]+$/.test(hexClean) && /^[0-9a-fA-F ]+$/.test(trimmed);
  if (looksHex && hexClean.length > 0 && hexClean.length % 2 === 0) {
    const bytes: number[] = [];
    for (let i = 0; i < hexClean.length; i += 2) {
      bytes.push(parseInt(hexClean.slice(i, i + 2), 16));
    }
    return bytes;
  }

  // Modo texto: bytes UTF-8 + terminador CRLF.
  const bytes = Array.from(new TextEncoder().encode(trimmed));
  bytes.push(0x0d, 0x0a);
  return bytes;
}

async function onSend(): Promise<void> {
  const bytes = parseTxInput(sendInput.value);
  if (bytes.length === 0) return;

  if (connected && isTauri && !simulating) {
    try {
      await invoke<number>("send_data", { data: bytes });
    } catch (err) {
      statusText.textContent = `Error TX: ${String(err)}`;
      return;
    }
  }
  addFrame("TX", bytes);
  sendInput.value = "";
}

// ---------------------------------------------------------------------------
// Controles (pausar / limpiar / guardar)
// ---------------------------------------------------------------------------

function togglePause(): void {
  paused = !paused;
  pauseButton.textContent = paused ? "Reanudar" : "Pausar";
  if (!paused) {
    renderAll();
  }
  updateStatus();
}

function clearFrames(): void {
  frames = [];
  bytesRx = 0;
  bytesTx = 0;
  frameBody.innerHTML = "";
  updateCounters();
}

function saveCapture(): void {
  const header = "#,Hora,Dir,Longitud,Hexadecimal,ASCII";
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
  const content = header + "\n" + lines.join("\n") + "\n";

  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const d = new Date();
  const stamp =
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  a.href = url;
  a.download = `captura_${stamp}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Auto-scroll inteligente
// ---------------------------------------------------------------------------

function handleScroll(): void {
  const c = frameContainer;
  autoScroll = c.scrollTop + c.clientHeight >= c.scrollHeight - 4;
}

// ---------------------------------------------------------------------------
// Cableado de eventos
// ---------------------------------------------------------------------------

refreshButton.addEventListener("click", () => void refreshPorts());
connectButton.addEventListener("click", () => {
  if (connected) void disconnectPort();
  else void connectPort();
});
simulateToggle.addEventListener("change", () => {
  if (simulateToggle.checked) startSimulation();
  else stopSimulation();
});
directionFilter.addEventListener("change", renderAll);
searchInput.addEventListener("input", renderAll);
pauseButton.addEventListener("click", togglePause);
clearButton.addEventListener("click", clearFrames);
saveButton.addEventListener("click", saveCapture);
sendButton.addEventListener("click", () => void onSend());
sendInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") void onSend();
});
frameContainer.addEventListener("scroll", handleScroll);

if (isTauri) {
  listen<{ data: number[] }>("rx-frame", (event) => {
    addFrame("RX", event.payload.data);
  }).catch((err) => console.error("No se pudo suscribir a rx-frame:", err));
}

// ---------------------------------------------------------------------------
// Inicialización
// ---------------------------------------------------------------------------

function init(): void {
  void refreshPorts();
  updateStatus();
  updateCounters();
}

init();
