import { contextBridge, ipcRenderer } from 'electron'
import type { Api, FrameEvent, SerialConfig, Status } from '../shared/types'

// ============================================================================
// Preload: puente seguro entre el renderer (sin acceso a Node) y el proceso
// principal. Expone window.api con las operaciones IPC que la UI puede usar.
// ============================================================================

// Objeto API que se expondrá al renderer mediante contextBridge.
const api: Api = {
  // Solicita la lista de puertos disponibles (invoke → respuesta del main).
  listPorts: () => ipcRenderer.invoke('serial:list-ports'),
  // Pide conectar con la configuración indicada.
  connect: (config: SerialConfig) => ipcRenderer.invoke('serial:connect', config),
  // Pide desconectar el puerto.
  disconnect: () => ipcRenderer.invoke('serial:disconnect'),
  // Pide enviar texto/bytes.
  send: (text: string) => ipcRenderer.invoke('serial:send', text),
  // Activa o desactiva el modo simulación.
  setSimulation: (enabled: boolean) => ipcRenderer.invoke('simulation:set', enabled),
  // Pide guardar la captura (pasando el contenido CSV).
  saveCapture: (content: string) => ipcRenderer.invoke('capture:save', content),
  // Se suscribe a las tramas que emite el main por el canal "frame".
  onFrame: (callback) => {
    // Listener que adapta el evento de IPC al callback del renderer.
    const listener = (_event: Electron.IpcRendererEvent, frame: FrameEvent): void => callback(frame)
    ipcRenderer.on('frame', listener)
    // Devuelve una función que deshace la suscripción.
    return () => {
      ipcRenderer.removeListener('frame', listener)
    }
  },
  // Se suscribe a los cambios de estado (canal "status").
  onStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: Status): void => callback(status)
    ipcRenderer.on('status', listener)
    return () => {
      ipcRenderer.removeListener('status', listener)
    }
  },
  // Se suscribe a avisos/mensajes del main (canal "notify").
  onNotify: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string): void => callback(message)
    ipcRenderer.on('notify', listener)
    return () => {
      ipcRenderer.removeListener('notify', listener)
    }
  }
}

// Expone la API en el objeto window del renderer bajo el nombre "api".
contextBridge.exposeInMainWorld('api', api)
