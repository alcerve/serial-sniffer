// Importa los estilos de la app (los empaqueta Vite).
import './style.css'
// Importa solo los tipos compartidos (se borran en tiempo de compilación).
import type { FrameEvent, SerialConfig, Status } from '../../shared/types'

// ============================================================================
// Renderer: toda la lógica de la interfaz. Recibe tramas/estado del main por
// IPC (window.api) y gestiona la tabla, los filtros, los contadores y los
// botones. No tiene acceso directo a Node ni al puerto serie.
// ============================================================================

// ---------- referencias a elementos ----------

// Helper que obtiene un elemento del DOM por id y lanza si no existe.
// El genérico T permite tipar el elemento según su etiqueta HTML real.
function $<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  // Si el id no existe, es un error de maquetado: se informa de inmediato.
  if (!node) throw new Error(`Missing element #${id}`)
  return node as T
}

// --- Zona superior: configuración de conexión -------------------------------
// Selector de puerto y botón de refrescar.
const portSelect = $<HTMLSelectElement>('port-select')
const btnRefresh = $<HTMLButtonElement>('btn-refresh')
// Selectores de parámetros del puerto.
const baudSelect = $<HTMLSelectElement>('baud-select')
const dataBitsSelect = $<HTMLSelectElement>('data-bits-select')
const paritySelect = $<HTMLSelectElement>('parity-select')
const stopBitsSelect = $<HTMLSelectElement>('stop-bits-select')
const flowSelect = $<HTMLSelectElement>('flow-select')
// Botón Conectar/Desconectar y el interruptor de simulación.
const btnConnect = $<HTMLButtonElement>('btn-connect')
const simToggle = $<HTMLInputElement>('sim-toggle')

// --- Zona central: filtros y tabla ------------------------------------------
// Selector de filtro por dirección y campo de búsqueda.
const dirFilter = $<HTMLSelectElement>('dir-filter')
const searchInput = $<HTMLInputElement>('search-input')
// Contenedor con scroll de la tabla, su tbody y el mensaje de "sin tramas".
const frameScroll = $<HTMLDivElement>('frame-scroll')
const tbody = $<HTMLTableSectionElement>('frame-tbody')
const emptyState = $<HTMLDivElement>('empty-state')

// --- Zona inferior: barra de estado -----------------------------------------
const statusDot = $<HTMLSpanElement>('status-dot')
const statusText = $<HTMLSpanElement>('status-text')
const bytesRxEl = $<HTMLSpanElement>('bytes-rx')
const bytesTxEl = $<HTMLSpanElement>('bytes-tx')
const frameCountEl = $<HTMLSpanElement>('frame-count')
const fpsEl = $<HTMLSpanElement>('fps')
const statusMsg = $<HTMLSpanElement>('status-msg')

// --- Zona inferior: controles -----------------------------------------------
const btnPause = $<HTMLButtonElement>('btn-pause')
const btnClear = $<HTMLButtonElement>('btn-clear')
const btnSave = $<HTMLButtonElement>('btn-save')
const sendInput = $<HTMLInputElement>('send-input')
const btnSend = $<HTMLButtonElement>('btn-send')

// Lista de controles de configuración que se habilitan/deshabilitan en bloque
// según el estado (conectado / simulando / desconectado).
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

// ---------- estado ----------

// Todas las tramas capturadas (se usan para la tabla y para guardar el CSV).
const frames: FrameEvent[] = []
// true mientras la captura está en pausa (no se pintan nuevas filas).
let paused = false
// Último estado recibido del main.
let currentStatus: Status = {
  connected: false,
  simulation: false,
  port: undefined,
  bytesRx: 0,
  bytesTx: 0,
  frameCount: 0
}
// Marcas de tiempo de las tramas del último segundo (para calcular tramas/s).
let recentFrameTimes: number[] = []
// Temporizador que oculta el mensaje transitorio de la barra de estado.
let messageTimer: number | undefined

// ---------- formato ----------

// Convierte un byte (0..255) a su representación hex de 2 dígitos en mayúsculas.
function hexByte(byte: number): string {
  return byte.toString(16).toUpperCase().padStart(2, '0')
}

// Convierte un array de bytes a una cadena hex separada por espacios.
function toHex(data: number[]): string {
  return data.map(hexByte).join(' ')
}

// Convierte un array de bytes a su ASCII (los no imprimibles como '.').
function toAscii(data: number[]): string {
  return data.map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.')).join('')
}

// Formatea una marca de tiempo como HH:MM:SS.mmm.
function formatTime(timestamp: number): string {
  const d = new Date(timestamp)
  // Rellena con ceros cada componente para mantener anchos fijos.
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  const ms = String(d.getMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${ms}`
}

// ---------- filtrado ----------

// Devuelve el término de búsqueda normalizado (minúsculas y sin espacios).
function searchTerm(): string {
  return searchInput.value.trim().toLowerCase()
}

// Decide si una trama debe mostrarse según el filtro de dirección y la búsqueda.
function matchesFilters(frame: FrameEvent): boolean {
  // Filtro de dirección: oculta las que no coinciden.
  if (dirFilter.value === 'tx' && frame.dir !== 'TX') return false
  if (dirFilter.value === 'rx' && frame.dir !== 'RX') return false
  const term = searchTerm()
  // Si hay búsqueda, comprueba que aparezca en hex o en ASCII.
  if (term) {
    const haystack = `${toHex(frame.data)} ${toAscii(frame.data)}`.toLowerCase()
    if (!haystack.includes(term)) return false
  }
  // Si supera todos los filtros, se muestra.
  return true
}

// ---------- render de la tabla ----------

// Rellena una celda con el texto dado resaltando las coincidencias de búsqueda.
function setHighlighted(cell: HTMLElement, text: string): void {
  const term = searchTerm()
  // Vacía la celda antes de reconstruir su contenido.
  cell.textContent = ''
  // Sin búsqueda activa, el texto va tal cual (camino más rápido).
  if (!term) {
    cell.textContent = text
    return
  }
  // Trabaja en minúsculas para que la comparación sea insensible a mayúsculas.
  const lower = text.toLowerCase()
  // Cursor sobre el texto original que indica hasta dónde se ha copiado.
  let cursor = 0
  // Posición de la siguiente coincidencia.
  let index = lower.indexOf(term, cursor)
  while (index !== -1) {
    // Copia el tramo previo a la coincidencia como texto plano.
    if (index > cursor) cell.appendChild(document.createTextNode(text.slice(cursor, index)))
    // Crea un <mark> para resaltar visualmente la coincidencia.
    const mark = document.createElement('mark')
    mark.textContent = text.slice(index, index + term.length)
    cell.appendChild(mark)
    // Avanza el cursor justo después de la coincidencia.
    cursor = index + term.length
    // Busca la siguiente coincidencia.
    index = lower.indexOf(term, cursor)
  }
  // Copia el tramo final restante (si queda).
  if (cursor < text.length) cell.appendChild(document.createTextNode(text.slice(cursor)))
  // Si la celda quedó vacía (caso extremo), restaura el texto sin resaltar.
  if (cell.childNodes.length === 0) cell.textContent = text
}

// Construye la fila <tr> de una trama (con sus 6 celdas).
function buildRow(frame: FrameEvent): HTMLTableRowElement {
  const tr = document.createElement('tr')
  // Asigna la clase según la dirección para colorear TX/RX de forma distinta.
  tr.classList.add(frame.dir === 'TX' ? 'row-tx' : 'row-rx')

  // Precalcula el texto hex y ASCII (se usa en celda y en el tooltip).
  const hexText = toHex(frame.data)
  const asciiText = toAscii(frame.data)

  // Celda de índice (#).
  const idxCell = document.createElement('td')
  idxCell.className = 'col-idx'
  idxCell.textContent = String(frame.id)

  // Celda de hora.
  const timeCell = document.createElement('td')
  timeCell.className = 'col-time'
  timeCell.textContent = formatTime(frame.timestamp)

  // Celda de dirección (TX/RX) con su clase de color.
  const dirCell = document.createElement('td')
  dirCell.className = 'col-dir'
  dirCell.textContent = frame.dir
  dirCell.classList.add(frame.dir === 'TX' ? 'dir-tx' : 'dir-rx')

  // Celda de longitud en bytes.
  const lenCell = document.createElement('td')
  lenCell.className = 'col-len'
  lenCell.textContent = String(frame.data.length)

  // Celda hex (monoespaciada) con resaltado y tooltip con el texto completo.
  const hexCell = document.createElement('td')
  hexCell.className = 'col-hex'
  hexCell.title = hexText
  setHighlighted(hexCell, hexText)

  // Celda ASCII con resaltado y tooltip.
  const asciiCell = document.createElement('td')
  asciiCell.className = 'col-ascii'
  asciiCell.title = asciiText
  setHighlighted(asciiCell, asciiText)

  // Añade las 6 celdas a la fila y la devuelve.
  tr.append(idxCell, timeCell, dirCell, lenCell, hexCell, asciiCell)
  return tr
}

// Indica si el usuario está cerca del final (para decidir si hacer auto-scroll).
function isNearBottom(): boolean {
  return frameScroll.scrollHeight - frameScroll.scrollTop - frameScroll.clientHeight < 40
}

// Añade una trama a la tabla (camino incremental, usado en cada trama nueva).
function appendFrame(frame: FrameEvent): void {
  // Si no pasa los filtros, no se añade a la vista.
  if (!matchesFilters(frame)) return
  // Recuerda si estaba pegado al final antes de añadir la fila.
  const stick = isNearBottom()
  // Añade la fila al tbody.
  tbody.appendChild(buildRow(frame))
  // Oculta el mensaje de "sin tramas".
  emptyState.style.display = 'none'
  // Si estaba al final, mantiene el scroll pegado al final (auto-scroll).
  if (stick) frameScroll.scrollTop = frameScroll.scrollHeight
}

// Reconstruye la tabla entera (al cambiar filtros, reanudar o limpiar).
function rebuildTable(): void {
  // Vacía el tbody.
  tbody.textContent = ''
  // Calcula las tramas visibles según los filtros.
  const visible = frames.filter(matchesFilters)
  // Usa un fragmento para insertar todas las filas de una sola vez (rendimiento).
  const fragment = document.createDocumentFragment()
  for (const frame of visible) fragment.appendChild(buildRow(frame))
  tbody.appendChild(fragment)
  // Muestra el estado vacío solo si no hay ninguna fila visible.
  emptyState.style.display = visible.length === 0 ? 'flex' : 'none'
  // Fuerza el scroll al final.
  frameScroll.scrollTop = frameScroll.scrollHeight
}

// ---------- estado (barra) ----------

// Aplica un estado recibido del main a la interfaz (contadores, botones, etc.).
function applyStatus(status: Status): void {
  currentStatus = status
  // Sincroniza el interruptor de simulación con el estado real.
  simToggle.checked = status.simulation
  // Actualiza los contadores de la barra de estado.
  bytesRxEl.textContent = String(status.bytesRx)
  bytesTxEl.textContent = String(status.bytesTx)
  frameCountEl.textContent = String(status.frameCount)

  // Tres estados excluyentes: simulando, conectado o desconectado.
  if (status.simulation) {
    // Simulando: punto azul, deshabilita configuración y mantiene el interruptor.
    statusDot.className = 'status-dot status-sim'
    statusText.textContent = 'Simulación'
    configControls.forEach((control) => (control.disabled = true))
    simToggle.disabled = false
  } else if (status.connected) {
    // Conectado: punto verde, deshabilita configuración salvo el botón desconectar.
    statusDot.className = 'status-dot status-on'
    statusText.textContent = `Conectado — ${status.port ?? ''}`
    btnConnect.textContent = 'Desconectar'
    configControls.forEach((control) => (control.disabled = true))
    btnConnect.disabled = false
    simToggle.disabled = true
  } else {
    // Desconectado: punto gris y todo habilitado.
    statusDot.className = 'status-dot status-off'
    statusText.textContent = 'Desconectado'
    btnConnect.textContent = 'Conectar'
    configControls.forEach((control) => (control.disabled = false))
    simToggle.disabled = false
  }
}

// Muestra un mensaje transitorio en la barra de estado (se oculta a los 5 s).
function setStatusMessage(text: string): void {
  statusMsg.textContent = text
  // Cancela el temporizador anterior si lo había.
  if (messageTimer) window.clearTimeout(messageTimer)
  // Programa el borrado del mensaje.
  messageTimer = window.setTimeout(() => {
    statusMsg.textContent = ''
    messageTimer = undefined
  }, 5000)
}

// ---------- acciones ----------

// Carga la lista de puertos disponibles en el selector.
async function refreshPorts(): Promise<void> {
  // Vacía el selector actual.
  portSelect.innerHTML = ''
  try {
    // Pide al main la lista de puertos.
    const ports = await window.api.listPorts()
    if (ports.length === 0) {
      // Sin puertos: muestra una opción informativa.
      const option = document.createElement('option')
      option.value = ''
      option.textContent = 'Sin puertos'
      portSelect.appendChild(option)
    } else {
      // Rellena el selector con cada puerto (ruta + descripción si la hay).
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

// Lee la configuración actual de los selectores y la devuelve tipada.
function readConfig(): SerialConfig {
  return {
    path: portSelect.value,
    baudRate: Number(baudSelect.value),
    // Convierte las cadenas de los selectores a los tipos esperados.
    dataBits: Number(dataBitsSelect.value) as 7 | 8,
    parity: paritySelect.value as SerialConfig['parity'],
    stopBits: Number(stopBitsSelect.value) as 1 | 2,
    flowControl: flowSelect.value as SerialConfig['flowControl']
  }
}

// Gestiona el clic en Conectar/Desconectar.
async function handleConnect(): Promise<void> {
  // Si ya está conectado, el botón actúa como "Desconectar".
  if (currentStatus.connected) {
    await window.api.disconnect()
    return
  }
  // Exige haber seleccionado un puerto antes de conectar.
  if (!portSelect.value) {
    setStatusMessage('Selecciona un puerto')
    return
  }
  // Deshabilita el botón mientras dure la operación.
  btnConnect.disabled = true
  try {
    // Pide conectar con la configuración leída.
    const result = await window.api.connect(readConfig())
    // Si falló, muestra el error devuelto por el main.
    if (!result.ok) setStatusMessage(result.error ?? 'No se pudo conectar')
  } catch (error) {
    setStatusMessage(`Error de conexión: ${(error as Error).message}`)
  } finally {
    // Reactiva el botón siempre (tanto en éxito como en error).
    btnConnect.disabled = false
  }
}

// Gestiona el envío de texto/bytes (TX).
async function handleSend(): Promise<void> {
  const text = sendInput.value
  // No hace nada si el campo está vacío.
  if (!text) return
  // Deshabilita el botón Enviar durante la operación.
  btnSend.disabled = true
  try {
    // Envía el texto al main.
    const result = await window.api.send(text)
    if (!result.ok) {
      setStatusMessage(result.error ?? 'Error al enviar')
      return
    }
    // Vacía el campo tras un envío correcto.
    sendInput.value = ''
  } catch (error) {
    setStatusMessage(`Error: ${(error as Error).message}`)
  } finally {
    btnSend.disabled = false
  }
}

// Escapa un valor para CSV (entrecomilla si contiene comas, comillas o saltos).
function csvEscape(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

// Construye el contenido CSV completo de todas las tramas capturadas.
function buildCsv(): string {
  // Cabecera con los nombres de columna.
  const header = ['#', 'Hora', 'Dir', 'Longitud', 'Hexadecimal', 'ASCII'].join(',')
  // Una línea por trama, con cada campo escapado.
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
  // BOM (U+FEFF) para que Excel abra el CSV UTF-8 correctamente.
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`
}

// Gestiona el guardado de la captura a fichero.
async function handleSave(): Promise<void> {
  // Sin tramas no hay nada que guardar.
  if (frames.length === 0) {
    setStatusMessage('No hay tramas que guardar')
    return
  }
  // Pide al main que muestre el diálogo y escriba el fichero.
  const result = await window.api.saveCapture(buildCsv())
  if (result.saved) setStatusMessage(`Captura guardada en ${result.path}`)
  else if (result.error) setStatusMessage(result.error)
  else setStatusMessage('Guardado cancelado')
}

// ---------- conexión de eventos ----------

// Asocia cada botón/control con su manejador.
btnRefresh.addEventListener('click', refreshPorts)
btnConnect.addEventListener('click', handleConnect)
btnSend.addEventListener('click', handleSend)
// Permite enviar con Enter desde el campo de texto.
sendInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void handleSend()
})
// El interruptor pide al main activar/desactivar la simulación.
simToggle.addEventListener('change', () => {
  void window.api.setSimulation(simToggle.checked)
})

// Al cambiar filtro o búsqueda se reconstruye la tabla.
dirFilter.addEventListener('change', rebuildTable)
searchInput.addEventListener('input', rebuildTable)

// Pausar/Reanudar alterna la bandera y actualiza el texto del botón.
btnPause.addEventListener('click', () => {
  paused = !paused
  btnPause.textContent = paused ? 'Reanudar' : 'Pausar'
  // Marca visualmente el botón mientras está en pausa.
  btnPause.classList.toggle('btn-active', paused)
  // Al reanudar, se reconstruye para mostrar las tramas acumuladas.
  if (!paused) rebuildTable()
  setStatusMessage(paused ? 'Captura en pausa' : 'Captura reanudada')
})

// Limpiar vacía la vista (y las tramas en memoria).
btnClear.addEventListener('click', () => {
  frames.length = 0
  tbody.textContent = ''
  emptyState.style.display = 'flex'
  recentFrameTimes = []
  setStatusMessage('Vista limpia')
})

// Guardar captura lanza el diálogo de guardado.
btnSave.addEventListener('click', () => {
  void handleSave()
})

// Suscripciones a los canales del main.
window.api.onFrame((frame) => {
  // Guarda la trama en memoria (siempre, para CSV y para reconstruir).
  frames.push(frame)
  // Registra su marca de tiempo para el cálculo de tramas/s.
  recentFrameTimes.push(performance.now())
  // Solo pinta la fila si la captura no está en pausa.
  if (!paused) appendFrame(frame)
})

// El estado se aplica directamente; los avisos se muestran como mensaje.
window.api.onStatus(applyStatus)
window.api.onNotify(setStatusMessage)

// Actualización de tramas/s: descarta las marcas más antiguas de 1 segundo.
window.setInterval(() => {
  const cutoff = performance.now() - 1000
  recentFrameTimes = recentFrameTimes.filter((time) => time >= cutoff)
  fpsEl.textContent = String(recentFrameTimes.length)
}, 500)

// ---------- inicio ----------
// Carga la lista de puertos al arrancar.
void refreshPorts()
