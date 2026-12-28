// Frame delimiting: split incoming bytes by a newline delimiter and/or by a
// silence timeout (default 50 ms) so that non-newline-terminated frames still close.

export class FrameParser {
  private buffer: number[] = []
  private silenceTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly onFrame: (data: number[]) => void,
    private readonly silenceMs = 50
  ) {}

  push(chunk: Buffer): void {
    for (const byte of chunk) this.buffer.push(byte)
    this.emitDelimitedFrames()
    this.armSilenceTimer()
  }

  flush(): void {
    this.clearSilenceTimer()
    if (this.buffer.length > 0) {
      const frame = this.buffer.splice(0, this.buffer.length)
      this.onFrame(frame)
    }
  }

  clear(): void {
    this.clearSilenceTimer()
    this.buffer = []
  }

  private emitDelimitedFrames(): void {
    for (;;) {
      const newline = this.buffer.indexOf(0x0a)
      if (newline === -1) break
      const frame = this.buffer.splice(0, newline + 1)
      while (frame.length > 0 && (frame[frame.length - 1] === 0x0a || frame[frame.length - 1] === 0x0d)) {
        frame.pop()
      }
      if (frame.length > 0) this.onFrame(frame)
    }
  }

  private armSilenceTimer(): void {
    this.clearSilenceTimer()
    this.silenceTimer = setTimeout(() => {
      this.silenceTimer = null
      if (this.buffer.length > 0) {
        const frame = this.buffer.splice(0, this.buffer.length)
        this.onFrame(frame)
      }
    }, this.silenceMs)
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer)
      this.silenceTimer = null
    }
  }
}
