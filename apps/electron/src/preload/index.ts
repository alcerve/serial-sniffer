import { contextBridge, ipcRenderer } from 'electron'
import type { Api, FrameEvent, SerialConfig, Status } from '../shared/types'

const api: Api = {
  listPorts: () => ipcRenderer.invoke('serial:list-ports'),
  connect: (config: SerialConfig) => ipcRenderer.invoke('serial:connect', config),
  disconnect: () => ipcRenderer.invoke('serial:disconnect'),
  send: (text: string) => ipcRenderer.invoke('serial:send', text),
  setSimulation: (enabled: boolean) => ipcRenderer.invoke('simulation:set', enabled),
  saveCapture: (content: string) => ipcRenderer.invoke('capture:save', content),
  onFrame: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, frame: FrameEvent): void => callback(frame)
    ipcRenderer.on('frame', listener)
    return () => {
      ipcRenderer.removeListener('frame', listener)
    }
  },
  onStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: Status): void => callback(status)
    ipcRenderer.on('status', listener)
    return () => {
      ipcRenderer.removeListener('status', listener)
    }
  },
  onNotify: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string): void => callback(message)
    ipcRenderer.on('notify', listener)
    return () => {
      ipcRenderer.removeListener('notify', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
