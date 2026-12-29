// Referencia a los tipos de Vite (import.meta.env, assets, etc.).
/// <reference types="vite/client" />

import type { Api } from '../../shared/types'

// Amplía la interfaz global Window para que TypeScript conozca window.api.
declare global {
  interface Window {
    // API expuesta por el preload a través del contextBridge.
    api: Api
  }
}

// Convierte este fichero en un módulo para que el "declare global" sea válido.
export {}
