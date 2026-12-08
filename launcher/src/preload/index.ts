import { contextBridge, ipcRenderer } from 'electron'
import { encodeBridgeError } from '../shared/bridge-error'
import { IPC } from '../shared/ipc'
import type {
  ChuyaBridge,
  GameStateEvent,
  IpcResponse,
  WindowAction
} from '../shared/types'

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const response = (await ipcRenderer.invoke(channel, ...args)) as IpcResponse<T>
  if (!response.ok) {
    throw new Error(encodeBridgeError(response.error))
  }
  return response.data
}

function subscribe<T>(
  channel: string,
  listener: (payload: T) => void
): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: T): void => {
    listener(payload)
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

const bridge: ChuyaBridge = {
  app: {
    initialize: () => invoke(IPC.appInitialize),
    getInfo: () => invoke(IPC.appGetInfo)
  },
  auth: {
    login: (input) => invoke(IPC.authLogin, input),
    refresh: () => invoke(IPC.authRefresh),
    logout: () => invoke(IPC.authLogout),
    importYggdrasil: (payload) => invoke(IPC.authImportYggdrasil, payload),
    retryExternalLogin: () => invoke(IPC.authRetryExternalLogin),
    openProfileManager: () => invoke(IPC.authOpenProfileManager),
    openRegistration: () => invoke(IPC.authOpenRegistration),
    openPasswordReset: () => invoke(IPC.authOpenPasswordReset),
    openAccountCenter: () => invoke(IPC.authOpenAccountCenter)
  },
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (patch) => invoke(IPC.settingsUpdate, patch),
    chooseGameDir: () => invoke(IPC.settingsChooseGameDir),
    chooseJava: () => invoke(IPC.settingsChooseJava)
  },
  game: {
    scanVersions: (gameRoot) => invoke(IPC.gameScanVersions, gameRoot),
    scanJava: () => invoke(IPC.gameScanJava),
    launch: (input) => invoke(IPC.gameLaunch, input),
    openGameDir: () => invoke(IPC.gameOpenDir),
    openLogs: () => invoke(IPC.gameOpenLogs),
    readLatestLog: (maxLines) => invoke(IPC.gameReadLatestLog, maxLines)
  },
  server: {
    refreshStatus: () => invoke(IPC.serverRefreshStatus)
  },
  window: {
    control: (action: WindowAction) => invoke(IPC.windowControl, action)
  },
  events: {
    onGameState: (listener) =>
      subscribe<GameStateEvent>(IPC.eventGameState, listener),
    onBootstrapProgress: (listener) =>
      subscribe(IPC.eventBootstrapProgress, listener),
    onAuthInvalidated: (listener) =>
      subscribe(IPC.eventAuthInvalidated, listener),
    onAuthFlowClosed: (listener) =>
      subscribe(IPC.eventAuthFlowClosed, listener),
    onWindowMaximized: (listener) =>
      subscribe<boolean>(IPC.eventWindowMaximized, listener)
  }
}

contextBridge.exposeInMainWorld('chuya', bridge)
