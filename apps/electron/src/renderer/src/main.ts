import './style.css'
import type { FrameEvent, SerialConfig, Status } from '../../shared/types'

// ---------- element references ----------
function $<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element #${id}`)
  return node as T
}

const portSelect = $<HTMLSelectElement>('port-select')
const btnRefresh = $<HTMLButtonElement>('btn-refresh')
const baudSelect = $<HTMLSelectElement>('baud-select')
const dataBitsSelect = $<HTMLSelectElement>('data-bits-select')
const paritySelect = $<HTMLSelectElement>('parity-select')
const stopBitsSelect = $<HTMLSelectElement>('stop-bits-select')
const flowSelect = $<HTMLSelectElement>('flow-select')
const btnConnect = $<HTMLButtonElement>('btn-connect')
const simToggle = $<HTMLInputElement>('sim-toggle')

const dirFilter = $<HTMLSelectElement>('dir-filter')
const searchInput = $<HTMLInputElement>('search-input')
const frameScroll = $<HTMLDivElement>('frame-scroll')
const tbody = $<HTMLTableSectionElement>('frame-tbody')
const emptyState = $<HTMLDivElement>('empty-state')

const statusDot = $<HTMLSpanElement>('status-dot')
const statusText = $<HTMLSpanElement>('status-text')
const bytesRxEl = $<HTMLSpanElement>('bytes-rx')
const bytesTxEl = $<HTMLSpanElement>('bytes-tx')
const frameCountEl = $<HTMLSpanElement>('frame-count')
const fpsEl = $<HTMLSpanElement>('fps')
const statusMsg = $<HTMLSpanElement>('status-msg')

const btnPause = $<HTMLButtonElement>('btn-pause')
const btnClear = $<HTMLButtonElement>('btn-clear')
const btnSave = $<HTMLButtonElement>('btn-save')
const sendInput = $<HTMLInputElement>('send-input')
const btnSend = $<HTMLButtonElement>('btn-send')

const configControls: (HTMLSelectElement | HTMLButtonElement)[] = [
  portSelect,
  btnRefresh,
  baudSelect,
  dataBitsSelect,
  paritySelect,
  stopBitsSelect,
  flowSelect,
  btnConnect
]

// ---------- state ----------
const frames: FrameEvent[] = []
let paused = false
let currentStatus: Status = {
  connected: false,
  simulation: false,
  port: undefined,
  bytesRx: 0,
  bytesTx: 0,
  frameCount: 0
}
let recentFrameTimes: number[] = []
let messageTimer: number | undefined

// ---------- formatting ----------
function hexByte(byte: number): string {
  return byte.toString(16).toUpperCase().padStart(2, '0')
}

function toHex(data: number[]): string {
  return data.map(hexByte).join(' ')
}

function toAscii(data: number[]): string {
  return data.map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.')).join('')
}

function formatTime(timestamp: number): string {
  const d = new Date(timestamp)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  const ms = String(d.getMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${ms}`
}

// ---------- filtering ----------
function searchTerm(): string {
  return searchInput.value.trim().toLowerCase()
}

function matchesFilters(frame: FrameEvent): boolean {
  if (dirFilter.value === 'tx' && frame.dir !== 'TX') return false
  if (dirFilter.value === 'rx' && frame.dir !== 'RX') return false
  const term = searchTerm()
  if (term) {
    const haystack = `${toHex(frame.data)} ${toAscii(frame.data)}`.toLowerCase()
    if (!haystack.includes(term)) return false
  }
  return true
}

// ---------- table rendering ----------
function setHighlighted(cell: HTMLElement, text: string): void {
  const term = searchTerm()
  cell.textContent = ''
  if (!term) {
    cell.textContent = text
    return
  }
  const lower = text.toLowerCase()
  let cursor = 0
  let index = lower.indexOf(term, cursor)
  while (index !== -1) {
    if (index > cursor) cell.appendChild(document.createTextNode(text.slice(cursor, index)))
    const mark = document.createElement('mark')
    mark.textContent = text.slice(index, index + term.length)
    cell.appendChild(mark)
    cursor = index + term.length
    index = lower.indexOf(term, cursor)
  }
  if (cursor < text.length) cell.appendChild(document.createTextNode(text.slice(cursor)))
  if (cell.childNodes.length === 0) cell.textContent = text
}

function buildRow(frame: FrameEvent): HTMLTableRowElement {
  const tr = document.createElement('tr')
  tr.classList.add(frame.dir === 'TX' ? 'row-tx' : 'row-rx')

  const hexText = toHex(frame.data)
  const asciiText = toAscii(frame.data)

  const idxCell = document.createElement('td')
  idxCell.className = 'col-idx'
  idxCell.textContent = String(frame.id)

  const timeCell = document.createElement('td')
  timeCell.className = 'col-time'
  timeCell.textContent = formatTime(frame.timestamp)

  const dirCell = document.createElement('td')
  dirCell.className = 'col-dir'
  dirCell.textContent = frame.dir
  dirCell.classList.add(frame.dir === 'TX' ? 'dir-tx' : 'dir-rx')

  const lenCell = document.createElement('td')
  lenCell.className = 'col-len'
  lenCell.textContent = String(frame.data.length)

  const hexCell = document.createElement('td')
  hexCell.className = 'col-hex'
  hexCell.title = hexText
  setHighlighted(hexCell, hexText)

  const asciiCell = document.createElement('td')
  asciiCell.className = 'col-ascii'
  asciiCell.title = asciiText
  setHighlighted(asciiCell, asciiText)

  tr.append(idxCell, timeCell, dirCell, lenCell, hexCell, asciiCell)
  return tr
}

function isNearBottom(): boolean {
  return frameScroll.scrollHeight - frameScroll.scrollTop - frameScroll.clientHeight < 40
}

function appendFrame(frame: FrameEvent): void {
  if (!matchesFilters(frame)) return
  const stick = isNearBottom()
  tbody.appendChild(buildRow(frame))
  emptyState.style.display = 'none'
  if (stick) frameScroll.scrollTop = frameScroll.scrollHeight
}

function rebuildTable(): void {
  tbody.textContent = ''
  const visible = frames.filter(matchesFilters)
  const fragment = document.createDocumentFragment()
  for (const frame of visible) fragment.appendChild(buildRow(frame))
  tbody.appendChild(fragment)
  emptyState.style.display = visible.length === 0 ? 'flex' : 'none'
  frameScroll.scrollTop = frameScroll.scrollHeight
}

// ---------- status ----------
function applyStatus(status: Status): void {
  currentStatus = status
  simToggle.checked = status.simulation
  bytesRxEl.textContent = String(status.bytesRx)
  bytesTxEl.textContent = String(status.bytesTx)
  frameCountEl.textContent = String(status.frameCount)

  if (status.simulation) {
    statusDot.className = 'status-dot status-sim'
    statusText.textContent = 'Simulación'
    configControls.forEach((control) => (control.disabled = true))
    simToggle.disabled = false
  } else if (status.connected) {
    statusDot.className = 'status-dot status-on'
    statusText.textContent = `Conectado — ${status.port ?? ''}`
    btnConnect.textContent = 'Desconectar'
    configControls.forEach((control) => (control.disabled = true))
    btnConnect.disabled = false
    simToggle.disabled = true
  } else {
    statusDot.className = 'status-dot status-off'
    statusText.textContent = 'Desconectado'
    btnConnect.textContent = 'Conectar'
    configControls.forEach((control) => (control.disabled = false))
    simToggle.disabled = false
  }
}

function setStatusMessage(text: string): void {
  statusMsg.textContent = text
  if (messageTimer) window.clearTimeout(messageTimer)
  messageTimer = window.setTimeout(() => {
    statusMsg.textContent = ''
    messageTimer = undefined
  }, 5000)
}

// ---------- actions ----------
async function refreshPorts(): Promise<void> {
  portSelect.innerHTML = ''
  try {
    const ports = await window.api.listPorts()
    if (ports.length === 0) {
      const option = document.createElement('option')
      option.value = ''
      option.textContent = 'Sin puertos'
      portSelect.appendChild(option)
    } else {
      for (const port of ports) {
        const option = document.createElement('option')
        option.value = port.path
        option.textContent = port.description ? `${port.path} — ${port.description}` : port.path
        portSelect.appendChild(option)
      }
    }
  } catch (error) {
    setStatusMessage(`No se pudieron listar los puertos: ${(error as Error).message}`)
  }
}

function readConfig(): SerialConfig {
  return {
    path: portSelect.value,
    baudRate: Number(baudSelect.value),
    dataBits: Number(dataBitsSelect.value) as 7 | 8,
    parity: paritySelect.value as SerialConfig['parity'],
    stopBits: Number(stopBitsSelect.value) as 1 | 2,
    flowControl: flowSelect.value as SerialConfig['flowControl']
  }
}

async function handleConnect(): Promise<void> {
  if (currentStatus.connected) {
    await window.api.disconnect()
    return
  }
  if (!portSelect.value) {
    setStatusMessage('Selecciona un puerto')
    return
  }
  btnConnect.disabled = true
  try {
    const result = await window.api.connect(readConfig())
    if (!result.ok) setStatusMessage(result.error ?? 'No se pudo conectar')
  } catch (error) {
    setStatusMessage(`Error de conexión: ${(error as Error).message}`)
  } finally {
    btnConnect.disabled = false
  }
}

async function handleSend(): Promise<void> {
  const text = sendInput.value
  if (!text) return
  btnSend.disabled = true
  try {
    const result = await window.api.send(text)
    if (!result.ok) {
      setStatusMessage(result.error ?? 'Error al enviar')
      return
    }
    sendInput.value = ''
  } catch (error) {
    setStatusMessage(`Error: ${(error as Error).message}`)
  } finally {
    btnSend.disabled = false
  }
}

function csvEscape(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function buildCsv(): string {
  const header = ['#', 'Hora', 'Dir', 'Longitud', 'Hexadecimal', 'ASCII'].join(',')
  const lines = frames.map((frame) =>
    [
      String(frame.id),
      formatTime(frame.timestamp),
      frame.dir,
      String(frame.data.length),
      csvEscape(toHex(frame.data)),
      csvEscape(toAscii(frame.data))
    ].join(',')
  )
  // BOM so Excel opens the UTF-8 CSV correctly.
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`
}

async function handleSave(): Promise<void> {
  if (frames.length === 0) {
    setStatusMessage('No hay tramas que guardar')
    return
  }
  const result = await window.api.saveCapture(buildCsv())
  if (result.saved) setStatusMessage(`Captura guardada en ${result.path}`)
  else if (result.error) setStatusMessage(result.error)
  else setStatusMessage('Guardado cancelado')
}

// ---------- wiring ----------
btnRefresh.addEventListener('click', refreshPorts)
btnConnect.addEventListener('click', handleConnect)
btnSend.addEventListener('click', handleSend)
sendInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void handleSend()
})
simToggle.addEventListener('change', () => {
  void window.api.setSimulation(simToggle.checked)
})

dirFilter.addEventListener('change', rebuildTable)
searchInput.addEventListener('input', rebuildTable)

btnPause.addEventListener('click', () => {
  paused = !paused
  btnPause.textContent = paused ? 'Reanudar' : 'Pausar'
  btnPause.classList.toggle('btn-active', paused)
  if (!paused) rebuildTable()
  setStatusMessage(paused ? 'Captura en pausa' : 'Captura reanudada')
})

btnClear.addEventListener('click', () => {
  frames.length = 0
  tbody.textContent = ''
  emptyState.style.display = 'flex'
  recentFrameTimes = []
  setStatusMessage('Vista limpia')
})

btnSave.addEventListener('click', () => {
  void handleSave()
})

window.api.onFrame((frame) => {
  frames.push(frame)
  recentFrameTimes.push(performance.now())
  if (!paused) appendFrame(frame)
})

window.api.onStatus(applyStatus)
window.api.onNotify(setStatusMessage)

// fps refresh (decays to 0 when no frames arrive)
window.setInterval(() => {
  const cutoff = performance.now() - 1000
  recentFrameTimes = recentFrameTimes.filter((time) => time >= cutoff)
  fpsEl.textContent = String(recentFrameTimes.length)
}, 500)

// ---------- init ----------
void refreshPorts()
