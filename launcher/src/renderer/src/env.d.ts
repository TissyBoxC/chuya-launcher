/// <reference types="vite/client" />

import type { ChuyaBridge } from '../../shared/types'

declare global {
  interface Window {
    chuya: ChuyaBridge
  }
}

export {}
