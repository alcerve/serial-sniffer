import type { Direction } from '../shared/types'

// Synthetic demo frames (Modbus / NMEA style), generated every 200 ms (5 frames/s).

const INTERVAL_MS = 200

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function str2bytes(text: string): number[] {
  return Array.from(Buffer.from(text, 'utf8'))
}

function modbusCrc(bytes: number[]): [number, number] {
  let crc = 0xffff
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1
    }
  }
  return [crc & 0xff, (crc >> 8) & 0xff]
}

function modbusFrame(address: number, func: number, payload: number[]): number[] {
  const head = [address, func, ...payload]
  const [lo, hi] = modbusCrc(head)
  return [...head, lo, hi]
}

function nmeaChecksum(body: string): string {
  let checksum = 0
  for (let i = 0; i < body.length; i++) checksum ^= body.charCodeAt(i)
  return checksum.toString(16).toUpperCase().padStart(2, '0')
}

function nmeaSentence(body: string): number[] {
  return str2bytes(`$${body}*${nmeaChecksum(body)}\r\n`)
}

function timeFields(): { hh: string; mm: string; ss: string } {
  const now = new Date()
  return {
    hh: String(now.getHours()).padStart(2, '0'),
    mm: String(now.getMinutes()).padStart(2, '0'),
    ss: String(now.getSeconds()).padStart(2, '0')
  }
}

function nmeaGga(): number[] {
  const { hh, mm, ss } = timeFields()
  const latMin = `${String(randomInt(0, 59)).padStart(2, '0')}.${String(randomInt(0, 999)).padStart(3, '0')}`
  const lonMin = `${String(randomInt(0, 59)).padStart(2, '0')}.${String(randomInt(0, 999)).padStart(3, '0')}`
  const sats = randomInt(6, 12)
  const hdop = (randomInt(5, 20) / 10).toFixed(1)
  const altitude = (randomInt(4000, 7000) / 10).toFixed(1)
  const body = `GPGGA,${hh}${mm}${ss},48${latMin},N,011${lonMin},E,1,${sats},${hdop},${altitude},M,46.9,M,,`
  return nmeaSentence(body)
}

function nmeaRmc(): number[] {
  const { hh, mm, ss } = timeFields()
  const now = new Date()
  const date = `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getFullYear()).slice(2)}`
  const speed = (randomInt(0, 1200) / 10).toFixed(1)
  const course = (randomInt(0, 3600) / 10).toFixed(1)
  const body = `GPRMC,${hh}${mm}${ss},A,4807.038,N,01131.000,E,${speed},${course},${date},,`
  return nmeaSentence(body)
}

function buildTx(): number[] {
  const address = randomInt(1, 247)
  switch (randomInt(0, 3)) {
    case 0:
      return modbusFrame(address, 0x03, [0x00, 0x00, 0x00, 0x0a])
    case 1:
      return modbusFrame(address, 0x04, [0x00, 0x10, 0x00, 0x02])
    case 2: {
      const register = randomInt(0, 0xffff)
      const value = randomInt(0, 0xffff)
      return modbusFrame(address, 0x06, [
        (register >> 8) & 0xff,
        register & 0xff,
        (value >> 8) & 0xff,
        value & 0xff
      ])
    }
    default:
      return str2bytes(`>${String(address).padStart(2, '0')}POLL\r\n`)
  }
}

function buildRx(): number[] {
  const address = randomInt(1, 247)
  switch (randomInt(0, 3)) {
    case 0: {
      const value = randomInt(0, 0xffff)
      return modbusFrame(address, 0x03, [0x02, (value >> 8) & 0xff, value & 0xff])
    }
    case 1: {
      const a = randomInt(0, 0xffff)
      const b = randomInt(0, 0xffff)
      return modbusFrame(address, 0x04, [0x04, (a >> 8) & 0xff, a & 0xff, (b >> 8) & 0xff, b & 0xff])
    }
    case 2:
      return nmeaGga()
    default:
      return nmeaRmc()
  }
}

export class Simulation {
  private timer: NodeJS.Timeout | null = null
  private tick = 0

  constructor(private readonly onFrame: (dir: Direction, data: number[]) => void) {}

  get running(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return
    this.emitNext()
    this.timer = setInterval(() => this.emitNext(), INTERVAL_MS)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private emitNext(): void {
    this.tick += 1
    const dir: Direction = this.tick % 2 === 1 ? 'TX' : 'RX'
    this.onFrame(dir, dir === 'TX' ? buildTx() : buildRx())
  }
}
