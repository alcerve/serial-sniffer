// Shared types between main, preload and renderer.
// Visible UI strings live in Spanish; identifiers and technical literals stay in English.

export type Parity = 'none' | 'even' | 'odd'
export type FlowControl = 'none' | 'rtscts' | 'xonxoff'
export type Direction = 'TX' | 'RX'

export interface SerialConfig {
  path: string
  baudRate: number
  dataBits: 7 | 8
  parity: Parity
  stopBits: 1 | 2
  flowControl: FlowControl
}

export interface PortDescriptor {
  path: string
  description?: string
}

export interface FrameEvent {
  id: number
  dir: Direction
  timestamp: number
  data: number[]
}

export interface Status {
  connected: boolean
  simulation: boolean
  port?: string
  bytesRx: number
  bytesTx: number
  frameCount: number
}

export interface ConnectResult {
  ok: boolean
  error?: string
}

export interface SendResult {
  ok: boolean
  error?: string
}

export interface SaveResult {
  saved: boolean
  path?: string
  error?: string
}

// API exposed to the renderer through the preload contextBridge.
export interface Api {
  listPorts(): Promise<PortDescriptor[]>
  connect(config: SerialConfig): Promise<ConnectResult>
  disconnect(): Promise<void>
  send(text: string): Promise<SendResult>
  setSimulation(enabled: boolean): Promise<void>
  saveCapture(content: string): Promise<SaveResult>
  onFrame(callback: (frame: FrameEvent) => void): () => void
  onStatus(callback: (status: Status) => void): () => void
  onNotify(callback: (message: string) => void): () => void
}
