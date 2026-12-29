import { SerialPort } from 'serialport'
import type { SerialConfig } from '../shared/types'
import { FrameParser } from './frame-parser'

// ============================================================================
// Gestiona un único puerto serie real y enruta los bytes entrantes a través de
// un FrameParser para convertirlos en tramas.
// ============================================================================
export class SerialManager {
  // Puerto serie actualmente abierto (null si no hay conexión).
  private port: SerialPort | null = null
  // Parser de tramas asociado al puerto abierto.
  private parser: FrameParser | null = null

  constructor(
    // Callback que recibe cada trama RX completa.
    private readonly onFrame: (data: number[]) => void,
    // Callback para errores del puerto.
    private readonly onError: (message: string) => void,
    // Callback cuando el puerto se cierra (por nosotros o por desconexión física).
    private readonly onClosed: () => void
  ) {}

  // Indica si hay un puerto abierto en este momento.
  get isOpen(): boolean {
    // ?? false evita errores si this.port es null.
    return this.port?.isOpen ?? false
  }

  // Abre el puerto con la configuración recibida.
  async connect(config: SerialConfig): Promise<void> {
    // Cierra cualquier puerto anterior antes de abrir uno nuevo.
    await this.disconnect()

    // Crea la instancia del puerto sin abrirlo todavía (autoOpen: false).
    const port = new SerialPort({
      path: config.path,
      baudRate: config.baudRate,
      dataBits: config.dataBits,
      parity: config.parity,
      stopBits: config.stopBits,
      // Traduce el control de flujo a las banderas de serialport.
      rtscts: config.flowControl === 'rtscts',
      xon: config.flowControl === 'xonxoff',
      xoff: config.flowControl === 'xonxoff',
      autoOpen: false
    })

    // Crea un parser nuevo que reenviará las tramas al callback onFrame.
    const parser = new FrameParser((data) => this.onFrame(data))

    // Abre el puerto y espera a que termine la operación (promesa).
    await new Promise<void>((resolve, reject) => {
      port.open((error) => {
        // Si hay error, rechaza la promesa; si no, la resuelve.
        if (error) reject(error)
        else resolve()
      })
    })

    // Al recibir datos, los pasa al parser para trocearlos en tramas.
    port.on('data', (chunk: Buffer) => parser.push(chunk))
    // Reenvía los errores del puerto al callback onError.
    port.on('error', (error: Error) => this.onError(error.message))
    port.on('close', () => {
      // Al cerrarse, descarga lo que quede pendiente en el parser.
      parser.flush()
      // Limpia las referencias solo si sigue siendo el puerto actual.
      if (this.port === port) {
        this.port = null
        this.parser = null
      }
      // Avisa al proceso principal de que se cerró.
      this.onClosed()
    })

    // Guarda las referencias del puerto y del parser.
    this.port = port
    this.parser = parser
  }

  // Escribe bytes en el puerto abierto.
  async write(data: number[]): Promise<void> {
    const port = this.port
    // Si no hay puerto abierto, lanza un error.
    if (!port || !port.isOpen) {
      throw new Error('El puerto no está abierto')
    }
    // Espera a que termine la escritura mediante una promesa.
    await new Promise<void>((resolve, reject) => {
      port.write(Buffer.from(data), (error) => {
        // Resuelve o rechaza según el resultado de la escritura.
        if (error) reject(error)
        else resolve()
      })
    })
  }

  // Cierra el puerto si está abierto.
  async disconnect(): Promise<void> {
    const port = this.port
    // Vacía las referencias de inmediato.
    this.port = null
    this.parser = null
    // Si no había puerto, no hay nada que cerrar.
    if (!port) return
    // Si ya estaba cerrado, tampoco hay que hacer nada.
    if (!port.isOpen) return
    // Cierra el puerto y espera a que termine.
    await new Promise<void>((resolve) => {
      port.close(() => resolve())
    })
  }
}
