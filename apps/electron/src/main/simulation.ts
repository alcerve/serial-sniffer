import type { Direction } from '../shared/types'

// ============================================================================
// Genera tramas sintéticas de demostración (estilo Modbus / NMEA) cada 200 ms
// (5 tramas/s), alternando TX y RX, para poder ver la UI sin hardware.
// ============================================================================

// Intervalo de generación en milisegundos (5 tramas por segundo).
const INTERVAL_MS = 200

// Devuelve un entero aleatorio dentro del rango cerrado [min, max].
function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

// Convierte una cadena de texto en su representación UTF-8 como array de bytes.
function str2bytes(text: string): number[] {
  return Array.from(Buffer.from(text, 'utf8'))
}

// Calcula el CRC-16 de Modbus y lo devuelve como [byte bajo, byte alto].
function modbusCrc(bytes: number[]): [number, number] {
  // Valor inicial estándar del CRC-16 de Modbus.
  let crc = 0xffff
  for (const byte of bytes) {
    // XOR del byte actual con el byte bajo del CRC.
    crc ^= byte
    // Desplaza 8 veces (una por bit) aplicando el polinomio 0xA001.
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1
    }
  }
  // Devuelve primero el byte bajo y luego el alto (orden de transmisión Modbus).
  return [crc & 0xff, (crc >> 8) & 0xff]
}

// Construye una trama Modbus completa (dirección + función + datos + CRC).
function modbusFrame(address: number, func: number, payload: number[]): number[] {
  // Cabecera con dirección de esclavo, código de función y datos.
  const head = [address, func, ...payload]
  // Calcula el CRC a partir de la cabecera.
  const [lo, hi] = modbusCrc(head)
  // Añade el CRC (bajo y alto) al final de la trama.
  return [...head, lo, hi]
}

// Calcula el checksum XOR de una sentencia NMEA (entre $ y *).
function nmeaChecksum(body: string): string {
  let checksum = 0
  // XOR acumulado de todos los caracteres del cuerpo.
  for (let i = 0; i < body.length; i++) checksum ^= body.charCodeAt(i)
  // Devuelve el valor como hex de 2 dígitos en mayúsculas.
  return checksum.toString(16).toUpperCase().padStart(2, '0')
}

// Envuelve el cuerpo en una sentencia NMEA completa con checksum y CR/LF.
function nmeaSentence(body: string): number[] {
  return str2bytes(`$${body}*${nmeaChecksum(body)}\r\n`)
}

// Devuelve la hora actual formateada (hh/mm/ss con ceros a la izquierda).
function timeFields(): { hh: string; mm: string; ss: string } {
  const now = new Date()
  return {
    hh: String(now.getHours()).padStart(2, '0'),
    mm: String(now.getMinutes()).padStart(2, '0'),
    ss: String(now.getSeconds()).padStart(2, '0')
  }
}

// Construye una sentencia NMEA GGA (posición GPS) con valores aleatorios.
function nmeaGga(): number[] {
  // Obtiene la hora para incluirla en la sentencia.
  const { hh, mm, ss } = timeFields()
  // Minutos de latitud aleatorios con 3 decimales.
  const latMin = `${String(randomInt(0, 59)).padStart(2, '0')}.${String(randomInt(0, 999)).padStart(3, '0')}`
  // Minutos de longitud aleatorios con 3 decimales.
  const lonMin = `${String(randomInt(0, 59)).padStart(2, '0')}.${String(randomInt(0, 999)).padStart(3, '0')}`
  // Número de satélites, precisión y altitud aleatorios.
  const sats = randomInt(6, 12)
  const hdop = (randomInt(5, 20) / 10).toFixed(1)
  const altitude = (randomInt(4000, 7000) / 10).toFixed(1)
  // Compone el cuerpo de la sentencia GGA.
  const body = `GPGGA,${hh}${mm}${ss},48${latMin},N,011${lonMin},E,1,${sats},${hdop},${altitude},M,46.9,M,,`
  return nmeaSentence(body)
}

// Construye una sentencia NMEA RMC (datos mínimos de navegación).
function nmeaRmc(): number[] {
  // Hora actual para la sentencia.
  const { hh, mm, ss } = timeFields()
  const now = new Date()
  // Fecha en formato ddmmaa.
  const date = `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getFullYear()).slice(2)}`
  // Velocidad y rumbo aleatorios.
  const speed = (randomInt(0, 1200) / 10).toFixed(1)
  const course = (randomInt(0, 3600) / 10).toFixed(1)
  // Compone el cuerpo de la sentencia RMC.
  const body = `GPRMC,${hh}${mm}${ss},A,4807.038,N,01131.000,E,${speed},${course},${date},,`
  return nmeaSentence(body)
}

// Genera una trama TX (de nosotros hacia el dispositivo).
function buildTx(): number[] {
  // Dirección de esclavo Modbus aleatoria (1..247).
  const address = randomInt(1, 247)
  // Elige al azar uno de los cuatro tipos de trama TX.
  switch (randomInt(0, 3)) {
    case 0:
      // Lectura de registros de retención (función 0x03).
      return modbusFrame(address, 0x03, [0x00, 0x00, 0x00, 0x0a])
    case 1:
      // Lectura de registros de entrada (función 0x04).
      return modbusFrame(address, 0x04, [0x00, 0x10, 0x00, 0x02])
    case 2: {
      // Escritura de un único registro (función 0x06) con valores aleatorios.
      const register = randomInt(0, 0xffff)
      const value = randomInt(0, 0xffff)
      // Dirección del registro (2 bytes) y valor (2 bytes), en big-endian.
      return modbusFrame(address, 0x06, [
        (register >> 8) & 0xff,
        register & 0xff,
        (value >> 8) & 0xff,
        value & 0xff
      ])
    }
    default:
      // Consulta ASCII de ejemplo (texto plano).
      return str2bytes(`>${String(address).padStart(2, '0')}POLL\r\n`)
  }
}

// Genera una trama RX (del dispositivo hacia nosotros).
function buildRx(): number[] {
  // Dirección de esclavo Modbus aleatoria.
  const address = randomInt(1, 247)
  // Elige al azar uno de los cuatro tipos de trama RX.
  switch (randomInt(0, 3)) {
    case 0: {
      // Respuesta de lectura de registros de retención (función 0x03).
      const value = randomInt(0, 0xffff)
      return modbusFrame(address, 0x03, [0x02, (value >> 8) & 0xff, value & 0xff])
    }
    case 1: {
      // Respuesta de lectura de registros de entrada (función 0x04, 2 registros).
      const a = randomInt(0, 0xffff)
      const b = randomInt(0, 0xffff)
      return modbusFrame(address, 0x04, [0x04, (a >> 8) & 0xff, a & 0xff, (b >> 8) & 0xff, b & 0xff])
    }
    case 2:
      // Sentencia NMEA GGA.
      return nmeaGga()
    default:
      // Sentencia NMEA RMC.
      return nmeaRmc()
  }
}

// Generador del modo simulación: produce una trama por tick, alternando TX/RX.
export class Simulation {
  // Temporizador que dispara cada tick (null si está parado).
  private timer: NodeJS.Timeout | null = null
  // Contador de ticks para alternar la dirección TX/RX.
  private tick = 0

  constructor(private readonly onFrame: (dir: Direction, data: number[]) => void) {}

  // Indica si la simulación está en marcha.
  get running(): boolean {
    return this.timer !== null
  }

  // Arranca la generación periódica de tramas.
  start(): void {
    // Si ya está arrancada, no hace nada.
    if (this.timer) return
    // Emite una primera trama de inmediato.
    this.emitNext()
    // Y luego cada INTERVAL_MS milisegundos.
    this.timer = setInterval(() => this.emitNext(), INTERVAL_MS)
  }

  // Detiene la generación de tramas.
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  // Emite una trama: alterna TX y RX en cada tick.
  private emitNext(): void {
    this.tick += 1
    // Los ticks impares son TX y los pares RX.
    const dir: Direction = this.tick % 2 === 1 ? 'TX' : 'RX'
    // Construye la trama según la dirección y la reenvía al callback.
    this.onFrame(dir, dir === 'TX' ? buildTx() : buildRx())
  }
}
