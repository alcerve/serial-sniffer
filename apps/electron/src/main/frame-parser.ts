// ============================================================================
// Troceado de tramas: divide los bytes entrantes usando el salto de línea como
// delimitador y/o un timeout de silencio (50 ms por defecto), de modo que las
// tramas que no terminan en salto de línea también se cierren solas.
// ============================================================================

export class FrameParser {
  // Bytes pendientes que todavía no forman una trama completa.
  private buffer: number[] = []
  // Temporizador que detecta el silencio entre bytes.
  private silenceTimer: NodeJS.Timeout | null = null

  constructor(
    // Callback que recibe cada trama completa (array de bytes).
    private readonly onFrame: (data: number[]) => void,
    // Milisegundos de silencio para cerrar una trama (50 por defecto).
    private readonly silenceMs = 50
  ) {}

  // Añade un bloque de bytes recién leído del puerto.
  push(chunk: Buffer): void {
    // Acumula todos los bytes del bloque en el buffer.
    for (const byte of chunk) this.buffer.push(byte)
    // Cierra de inmediato las tramas delimitadas por salto de línea.
    this.emitDelimitedFrames()
    // Rearma el temporizador de silencio.
    this.armSilenceTimer()
  }

  // Fuerza el cierre de lo que quede pendiente (p. ej. al cerrar el puerto).
  flush(): void {
    this.clearSilenceTimer()
    if (this.buffer.length > 0) {
      // Extrae todo el buffer y lo emite como última trama.
      const frame = this.buffer.splice(0, this.buffer.length)
      this.onFrame(frame)
    }
  }

  // Descarta el buffer y el temporizador (para reutilizar el parser).
  clear(): void {
    this.clearSilenceTimer()
    this.buffer = []
  }

  // Emite todas las tramas completas que estén delimitadas por "\n".
  private emitDelimitedFrames(): void {
    // Bucle infinito controlado por el break interno.
    for (;;) {
      // Busca el primer salto de línea (0x0A) del buffer.
      const newline = this.buffer.indexOf(0x0a)
      // Si no hay salto de línea, no queda ninguna trama delimitada.
      if (newline === -1) break
      // Extrae los bytes hasta (e incluido) el salto de línea.
      const frame = this.buffer.splice(0, newline + 1)
      // Elimina el "\n" y el posible "\r" finales.
      while (frame.length > 0 && (frame[frame.length - 1] === 0x0a || frame[frame.length - 1] === 0x0d)) {
        frame.pop()
      }
      // Emite la trama solo si quedó algún byte útil.
      if (frame.length > 0) this.onFrame(frame)
    }
  }

  // Rearma el temporizador que cierra la trama tras un silencio.
  private armSilenceTimer(): void {
    this.clearSilenceTimer()
    this.silenceTimer = setTimeout(() => {
      this.silenceTimer = null
      // Si al cabo del silencio quedan bytes, se emiten como trama.
      if (this.buffer.length > 0) {
        const frame = this.buffer.splice(0, this.buffer.length)
        this.onFrame(frame)
      }
    }, this.silenceMs)
  }

  // Cancela el temporizador de silencio si estaba activo.
  private clearSilenceTimer(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer)
      this.silenceTimer = null
    }
  }
}
