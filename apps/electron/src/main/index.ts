import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SerialPort } from 'serialport'
import type {
  ConnectResult,
  FrameEvent,
  PortDescriptor,
  SaveResult,
  SendResult,
  SerialConfig,
  Status
} from '../shared/types'
import { parseInput } from './input'
import { SerialManager } from './serial-manager'
import { Simulation } from './simulation'

// ============================================================================
// Proceso principal (main): crea la ventana, abre el puerto serie, gestiona la
// simulación y expone los manejadores IPC que invoca el renderer. Es el único
// proceso con acceso a Node y a las APIs de Electron.
// ============================================================================

// Referencia a la ventana principal (null si no hay ninguna abierta).
let mainWindow: BrowserWindow | null = null
// Gestor del puerto serie real (se crea de forma perezosa al conectar).
let serialManager: SerialManager | null = null
// Generador del modo simulación (se crea de forma perezosa).
let simulation: Simulation | null = null
// Contador global de tramas, usado para numerar cada FrameEvent.
let frameId = 0

// Estado global que se envía al renderer por el canal "status".
const status: Status = {
  connected: false,
  simulation: false,
  port: undefined,
  bytesRx: 0,
  bytesTx: 0,
  frameCount: 0
}

// Envía el estado actual al renderer (copia para evitar mutaciones compartidas).
function broadcastStatus(): void {
  mainWindow?.webContents.send('status', { ...status })
}

// Envía un mensaje de aviso al renderer (p. ej. errores del puerto).
function notify(message: string): void {
  mainWindow?.webContents.send('notify', message)
}

// Crea una trama, actualiza contadores y la envía al renderer.
function emitFrame(dir: FrameEvent['dir'], data: number[]): void {
  // Incrementa el índice global de tramas.
  frameId += 1
  // Incrementa el contador total de tramas.
  status.frameCount += 1
  // Suma los bytes al contador correspondiente según la dirección.
  if (dir === 'TX') status.bytesTx += data.length
  else status.bytesRx += data.length
  // Construye el evento de trama (copia los bytes para no compartir referencias).
  const frame: FrameEvent = { id: frameId, dir, timestamp: Date.now(), data: [...data] }
  // Envía la trama al renderer por el canal "frame".
  mainWindow?.webContents.send('frame', frame)
  // Refresca también el estado (contadores) en la barra de estado.
  broadcastStatus()
}

// Detiene la simulación y marca el estado como "simulación desactivada".
function stopSimulation(): void {
  simulation?.stop()
  status.simulation = false
}

// Registra todos los manejadores IPC que el renderer puede invocar.
function registerIpc(): void {
  // --- Listar puertos serie disponibles -------------------------------------
  ipcMain.handle('serial:list-ports', async (): Promise<PortDescriptor[]> => {
    try {
      // SerialPort.list() enumera los puertos del sistema.
      const ports = await SerialPort.list()
      // Mapea cada puerto a un descriptor legible (ruta + descripción).
      return ports.map((port) => ({
        path: port.path,
        description:
          [port.manufacturer, port.serialNumber ? `SN ${port.serialNumber}` : '']
            .filter(Boolean)
            .join(' ') || undefined
      }))
    } catch {
      // Si falla el listado, devuelve una lista vacía.
      return []
    }
  })

  // --- Conectar a un puerto -------------------------------------------------
  ipcMain.handle('serial:connect', async (_event, config: SerialConfig): Promise<ConnectResult> => {
    // Conectar implica salir del modo simulación si estaba activo.
    stopSimulation()
    // Crea el gestor de puerto la primera vez (con sus callbacks).
    if (!serialManager) {
      serialManager = new SerialManager(
        // Las tramas que llegan del puerto son RX.
        (data) => emitFrame('RX', data),
        // Los errores se reenvían como avisos al renderer.
        (message) => notify(`Error del puerto: ${message}`),
        // Al cerrarse el puerto (por desconexión o fallo) se actualiza el estado.
        () => {
          status.connected = false
          status.port = undefined
          broadcastStatus()
        }
      )
    }
    try {
      // Abre el puerto con la configuración recibida.
      await serialManager.connect(config)
      // Actualiza el estado a conectado.
      status.connected = true
      status.simulation = false
      status.port = config.path
      broadcastStatus()
      return { ok: true }
    } catch (error) {
      // Si falla la apertura, marca desconectado y devuelve el error.
      status.connected = false
      status.port = undefined
      broadcastStatus()
      return { ok: false, error: (error as Error).message }
    }
  })

  // --- Desconectar ----------------------------------------------------------
  ipcMain.handle('serial:disconnect', async (): Promise<void> => {
    // Detiene la simulación si estuviera activa.
    stopSimulation()
    // Cierra el puerto real (si hay uno).
    await serialManager?.disconnect()
    // Actualiza el estado a desconectado.
    status.connected = false
    status.port = undefined
    broadcastStatus()
  })

  // --- Enviar datos (TX) ----------------------------------------------------
  ipcMain.handle('serial:send', async (_event, text: string): Promise<SendResult> => {
    // Convierte el texto del campo en bytes (hex o UTF-8).
    const data = parseInput(text)
    // Si no hay bytes, devuelve un error amistoso.
    if (data.length === 0) return { ok: false, error: 'Nada que enviar' }
    try {
      // En simulación, "enviar" simplemente añade una trama TX a la vista.
      if (status.simulation) {
        emitFrame('TX', data)
        return { ok: true }
      }
      // En puerto real, exige que haya conexión activa.
      if (!serialManager || !serialManager.isOpen) {
        return { ok: false, error: 'No hay conexión activa' }
      }
      // Escribe los bytes en el puerto.
      await serialManager.write(data)
      // Registra la trama TX enviada en la vista.
      emitFrame('TX', data)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  })

  // --- Activar/desactivar simulación ----------------------------------------
  ipcMain.handle('simulation:set', async (_event, enabled: boolean): Promise<void> => {
    if (enabled) {
      // Cierra el puerto real antes de entrar en simulación.
      await serialManager?.disconnect()
      status.connected = false
      status.port = undefined
      // Crea el generador la primera vez.
      if (!simulation) {
        simulation = new Simulation((dir, data) => emitFrame(dir, data))
      }
      // Arranca la generación periódica.
      simulation.start()
      status.simulation = true
    } else {
      // Detiene la simulación.
      stopSimulation()
    }
    broadcastStatus()
  })

  // --- Guardar captura ------------------------------------------------------
  ipcMain.handle('capture:save', async (event, content: string): Promise<SaveResult> => {
    // Recupera la ventana que hizo la petición (para anclar el diálogo).
    const win = BrowserWindow.fromWebContents(event.sender)
    // Opciones del diálogo de guardado (título, ruta por defecto y filtros).
    const options = {
      title: 'Guardar captura',
      defaultPath: join(app.getPath('documents'), 'captura-sniffer.csv'),
      filters: [
        { name: 'CSV', extensions: ['csv'] },
        { name: 'Texto plano', extensions: ['txt'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    }
    // Muestra el diálogo (anclado a la ventana si está disponible).
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    // Si se canceló o no hay ruta, no guarda nada.
    if (result.canceled || !result.filePath) return { saved: false }
    try {
      // Escribe el contenido CSV en la ruta elegida.
      await writeFile(result.filePath, content, 'utf8')
      return { saved: true, path: result.filePath }
    } catch (error) {
      return { saved: false, error: (error as Error).message }
    }
  })
}

// Crea la ventana principal de la aplicación.
function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: 'Serial Frame Sniffer',
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#16181d',
    // No mostrar hasta que esté lista (evita el parpadeo blanco inicial).
    show: false,
    // Oculta la barra de menú por defecto.
    autoHideMenuBar: true,
    webPreferences: {
      // Ruta al preload compilado.
      preload: join(__dirname, '../preload/index.js'),
      // Aísla el renderer del mundo Node (seguridad).
      contextIsolation: true,
      nodeIntegration: false,
      // Se desactiva el sandbox para que el preload pueda usar ipcRenderer.
      sandbox: false
    }
  })

  // Muestra la ventana cuando el renderer esté listo.
  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Abre enlaces externos en el navegador del sistema y niega nuevas ventanas.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  // En desarrollo, electron-vite sirve el renderer en una URL local.
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    // Carga la URL del servidor de desarrollo de Vite.
    mainWindow.loadURL(devServerUrl)
  } else {
    // En producción, carga el index.html compilado desde out/renderer.
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Libera la referencia cuando se cierra la ventana.
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

// Cuando Electron está listo, registra el IPC y crea la ventana.
app.whenReady().then(() => {
  registerIpc()
  createWindow()

  // En macOS, recrea la ventana al hacer clic en el icono del dock.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Antes de salir, detiene la simulación y cierra el puerto (best effort).
app.on('before-quit', () => {
  stopSimulation()
  void serialManager?.disconnect()
})

// Cierra la app al cerrar todas las ventanas (excepto en macOS).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
