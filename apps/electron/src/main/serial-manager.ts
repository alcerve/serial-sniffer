import { SerialPort } from 'serialport'
import type { SerialConfig } from '../shared/types'
import { FrameParser } from './frame-parser'

// Owns a single real serial port and routes incoming bytes through a FrameParser.
export class SerialManager {
  private port: SerialPort | null = null
  private parser: FrameParser | null = null

  constructor(
    private readonly onFrame: (data: number[]) => void,
    private readonly onError: (message: string) => void,
    private readonly onClosed: () => void
  ) {}

  get isOpen(): boolean {
    return this.port?.isOpen ?? false
  }

  async connect(config: SerialConfig): Promise<void> {
    await this.disconnect()

    const port = new SerialPort({
      path: config.path,
      baudRate: config.baudRate,
      dataBits: config.dataBits,
      parity: config.parity,
      stopBits: config.stopBits,
      rtscts: config.flowControl === 'rtscts',
      xon: config.flowControl === 'xonxoff',
      xoff: config.flowControl === 'xonxoff',
      autoOpen: false
    })

    const parser = new FrameParser((data) => this.onFrame(data))

    await new Promise<void>((resolve, reject) => {
      port.open((error) => {
        if (error) reject(error)
        else resolve()
      })
    })

    port.on('data', (chunk: Buffer) => parser.push(chunk))
    port.on('error', (error: Error) => this.onError(error.message))
    port.on('close', () => {
      parser.flush()
      if (this.port === port) {
        this.port = null
        this.parser = null
      }
      this.onClosed()
    })

    this.port = port
    this.parser = parser
  }

  async write(data: number[]): Promise<void> {
    const port = this.port
    if (!port || !port.isOpen) {
      throw new Error('El puerto no está abierto')
    }
    await new Promise<void>((resolve, reject) => {
      port.write(Buffer.from(data), (error) => {
        if (error) reject(error)
        else resolve()
      })
    })
  }

  async disconnect(): Promise<void> {
    const port = this.port
    this.port = null
    this.parser = null
    if (!port) return
    if (!port.isOpen) return
    await new Promise<void>((resolve) => {
      port.close(() => resolve())
    })
  }
}
