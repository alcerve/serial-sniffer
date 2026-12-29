// ============================================================================
// Tipos compartidos entre los procesos main, preload y renderer.
// Los textos visibles de la UI van en español; los identificadores y los
// literales técnicos se mantienen en inglés (convención del proyecto).
// ============================================================================

// Tipo de paridad soportada por el puerto serie (Ninguna / Par / Impar).
export type Parity = 'none' | 'even' | 'odd'

// Tipo de control de flujo soportado (Ninguno / RTS-CTS / XON-XOFF).
export type FlowControl = 'none' | 'rtscts' | 'xonxoff'

// Dirección de una trama: enviada por nosotros (TX) o recibida (RX).
export type Direction = 'TX' | 'RX'

// Configuración completa que el renderer envía al proceso principal
// para abrir un puerto serie concreto.
export interface SerialConfig {
  // Ruta del puerto (p. ej. "COM3" en Windows).
  path: string
  // Velocidad en baudios (9600, 115200, ...).
  baudRate: number
  // Bits de datos: 7 u 8.
  dataBits: 7 | 8
  // Paridad.
  parity: Parity
  // Bits de parada: 1 o 2.
  stopBits: 1 | 2
  // Control de flujo.
  flowControl: FlowControl
}

// Descriptor de un puerto disponible, tal como lo devuelve SerialPort.list().
export interface PortDescriptor {
  // Ruta del puerto.
  path: string
  // Descripción legible opcional (fabricante, número de serie...).
  description?: string
}

// Trama ya capturada, enviada del main al renderer por el canal "frame".
export interface FrameEvent {
  // Índice global de trama (crece con cada trama emitida).
  id: number
  // Dirección (TX o RX).
  dir: Direction
  // Marca de tiempo en milisegundos (Date.now()).
  timestamp: number
  // Bytes de la trama.
  data: number[]
}

// Estado global de la aplicación, emitido por el canal "status".
export interface Status {
  // Si hay un puerto real conectado.
  connected: boolean
  // Si el modo simulación está activo.
  simulation: boolean
  // Puerto al que se está conectado (si procede).
  port?: string
  // Total de bytes recibidos.
  bytesRx: number
  // Total de bytes enviados.
  bytesTx: number
  // Número total de tramas capturadas.
  frameCount: number
}

// Resultado de la operación de conexión.
export interface ConnectResult {
  // true si se pudo conectar.
  ok: boolean
  // Mensaje de error si falló.
  error?: string
}

// Resultado de la operación de envío.
export interface SendResult {
  // true si se envió correctamente.
  ok: boolean
  // Mensaje de error si falló.
  error?: string
}

// Resultado de la operación de guardar captura.
export interface SaveResult {
  // true si el fichero se escribió.
  saved: boolean
  // Ruta donde se guardó (si procede).
  path?: string
  // Mensaje de error si falló.
  error?: string
}

// API expuesta al renderer a través del contextBridge del preload.
// Define todo lo que window.api ofrece a la interfaz.
export interface Api {
  // Lista los puertos serie disponibles.
  listPorts(): Promise<PortDescriptor[]>
  // Abre un puerto con la configuración dada.
  connect(config: SerialConfig): Promise<ConnectResult>
  // Cierra el puerto abierto.
  disconnect(): Promise<void>
  // Envía texto o bytes hex por el puerto (o en simulación).
  send(text: string): Promise<SendResult>
  // Activa/desactiva el modo simulación.
  setSimulation(enabled: boolean): Promise<void>
  // Guarda la captura (el renderer pasa el contenido CSV).
  saveCapture(content: string): Promise<SaveResult>
  // Suscripción a tramas entrantes; devuelve una función para cancelar.
  onFrame(callback: (frame: FrameEvent) => void): () => void
  // Suscripción a cambios de estado.
  onStatus(callback: (status: Status) => void): () => void
  // Suscripción a mensajes/avisos del main.
  onNotify(callback: (message: string) => void): () => void
}
