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

let mainWindow: BrowserWindow | null = null
let serialManager: SerialManager | null = null
let simulation: Simulation | null = null
let frameId = 0

const status: Status = {
  connected: false,
  simulation: false,
  port: undefined,
  bytesRx: 0,
  bytesTx: 0,
  frameCount: 0
}

function broadcastStatus(): void {
  mainWindow?.webContents.send('status', { ...status })
}

function notify(message: string): void {
  mainWindow?.webContents.send('notify', message)
}

function emitFrame(dir: FrameEvent['dir'], data: number[]): void {
  frameId += 1
  status.frameCount += 1
  if (dir === 'TX') status.bytesTx += data.length
  else status.bytesRx += data.length
  const frame: FrameEvent = { id: frameId, dir, timestamp: Date.now(), data: [...data] }
  mainWindow?.webContents.send('frame', frame)
  broadcastStatus()
}

function stopSimulation(): void {
  simulation?.stop()
  status.simulation = false
}

function registerIpc(): void {
  ipcMain.handle('serial:list-ports', async (): Promise<PortDescriptor[]> => {
    try {
      const ports = await SerialPort.list()
      return ports.map((port) => ({
        path: port.path,
        description:
          [port.manufacturer, port.serialNumber ? `SN ${port.serialNumber}` : '']
            .filter(Boolean)
            .join(' ') || undefined
      }))
    } catch {
      return []
    }
  })

  ipcMain.handle('serial:connect', async (_event, config: SerialConfig): Promise<ConnectResult> => {
    stopSimulation()
    if (!serialManager) {
      serialManager = new SerialManager(
        (data) => emitFrame('RX', data),
        (message) => notify(`Error del puerto: ${message}`),
        () => {
          status.connected = false
          status.port = undefined
          broadcastStatus()
        }
      )
    }
    try {
      await serialManager.connect(config)
      status.connected = true
      status.simulation = false
      status.port = config.path
      broadcastStatus()
      return { ok: true }
    } catch (error) {
      status.connected = false
      status.port = undefined
      broadcastStatus()
      return { ok: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('serial:disconnect', async (): Promise<void> => {
    stopSimulation()
    await serialManager?.disconnect()
    status.connected = false
    status.port = undefined
    broadcastStatus()
  })

  ipcMain.handle('serial:send', async (_event, text: string): Promise<SendResult> => {
    const data = parseInput(text)
    if (data.length === 0) return { ok: false, error: 'Nada que enviar' }
    try {
      if (status.simulation) {
        emitFrame('TX', data)
        return { ok: true }
      }
      if (!serialManager || !serialManager.isOpen) {
        return { ok: false, error: 'No hay conexión activa' }
      }
      await serialManager.write(data)
      emitFrame('TX', data)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('simulation:set', async (_event, enabled: boolean): Promise<void> => {
    if (enabled) {
      await serialManager?.disconnect()
      status.connected = false
      status.port = undefined
      if (!simulation) {
        simulation = new Simulation((dir, data) => emitFrame(dir, data))
      }
      simulation.start()
      status.simulation = true
    } else {
      stopSimulation()
    }
    broadcastStatus()
  })

  ipcMain.handle('capture:save', async (event, content: string): Promise<SaveResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Guardar captura',
      defaultPath: join(app.getPath('documents'), 'captura-sniffer.csv'),
      filters: [
        { name: 'CSV', extensions: ['csv'] },
        { name: 'Texto plano', extensions: ['txt'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { saved: false }
    try {
      await writeFile(result.filePath, content, 'utf8')
      return { saved: true, path: result.filePath }
    } catch (error) {
      return { saved: false, error: (error as Error).message }
    }
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: 'Serial Frame Sniffer',
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#16181d',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    mainWindow.loadURL(devServerUrl)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  stopSimulation()
  void serialManager?.disconnect()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
