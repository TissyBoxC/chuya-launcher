import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
  type IpcMainInvokeEvent
} from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '../shared/ipc'
import type {
  AppInfo,
  AuthFlow,
  AuthServerImportResult,
  AuthSession,
  BootstrapData,
  BootstrapProgress,
  InitializeResult,
  IpcResponse,
  JavaInstall,
  LaunchInput,
  LaunchState,
  LauncherSettings,
  LauncherSettingsPatch,
  ServerStatus,
  VersionInfo,
  WindowAction
} from '../shared/types'
import {
  createBackend,
  type BackendProvider
} from './backend'
import {
  verifyServerBundle,
  verifyServerLaunchPlan
} from './bundle-integrity'
import { AppError, toErrorShape } from './errors'
import {
  AuthlibDragError,
  parseAuthlibDragPayload,
  validateYggdrasilImport
} from '../shared/authlib-drag'
import { is64BitJavaArchitecture } from '../shared/java-arch'
import { GameRunner } from './game-runner'
import { isManagedGameRoot } from './game-root-policy'
import { verifyCompanionGuard } from './guard-integrity'
import {
  chooseBestJava,
  probeJava,
  scanJavaInstalls
} from './java'
import { buildLaunchPlan, type LaunchPlan } from './launch-plan'
import {
  loadLauncherConfig,
  type LauncherConfig
} from './launcher-config'
import {
  findLatestGameLog,
  getLogDirectory,
  logLine,
  readLatestGameLog
} from './logger'
import {
  collectAuthAllowedOrigins,
  isAllowedAuthNavigation,
  isAllowedMainNavigation
} from './navigation-policy'
import {
  detectGameRoot,
  getAuthlibInjectorPath,
  getBrandAsset,
  getBundledGameRoot,
  getResourceRoot,
  getUserGameRoot,
  materializeBundledGame,
  pathExists
} from './paths'
import { enrichSessionProfile } from './profile'
import { startYggdrasilConnectLogin } from './oauth-login'
import { isInvalidSessionError } from './session-policy'
import {
  getMemoryCeiling,
  getSystemMemoryMb,
  SettingsStore
} from './settings'
import { SessionStore } from './session'
import {
  assertLaunchMemoryMb,
  assertSafeVersionId,
  sanitizeMemoryMb
} from './validation'
import { scanVersions } from './versions'

app.setName('ChuyaLauncher')
app.setAppUserModelId('com.chuya.launcher')

const capturePath = process.env.CHUYA_CAPTURE_PATH?.trim()
if (capturePath) {
  app.disableHardwareAcceleration()
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

const isDemo =
  !app.isPackaged &&
  (process.env.CHUYA_DEMO === '1' || process.argv.includes('--demo'))
const demoAutoLogin = isDemo && process.env.CHUYA_DEMO_AUTOLOGIN === '1'

let mainWindow: BrowserWindow | null = null
let authWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let gameRunning = false
let launchInProgress = false
let gameRunner = new GameRunner()
let initPromise: Promise<InitializeResult> | null = null
let settingsStore: SettingsStore
let sessionStore: SessionStore
let currentBackend: BackendProvider
let currentSettings: LauncherSettings
let currentBootstrap: BootstrapData
let currentSession: AuthSession | null = null
let currentStatus: ServerStatus
let currentVersions: VersionInfo[] = []
let currentJavas: JavaInstall[] = []
let initializationWarnings: string[] = []
let launcherConfig: LauncherConfig | null = null

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

function emitLaunchState(state: LaunchState): void {
  sendToRenderer(IPC.eventGameState, { state })
}

function emitBootstrapProgress(progress: BootstrapProgress): void {
  sendToRenderer(IPC.eventBootstrapProgress, progress)
}

function fallbackStatus(server: BootstrapData['server'], error: string): ServerStatus {
  return {
    online: false,
    host: server.host,
    port: server.port,
    playersOnline: 0,
    playersMax: 0,
    latencyMs: null,
    version: server.gameVersion,
    motd: server.displayAddress,
    checkedAt: new Date().toISOString(),
    error
  }
}

function appInfo(): AppInfo {
  return {
    name: '初芽启动器',
    version: app.getVersion(),
    electronVersion: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    demoMode: isDemo
  }
}

function clampMemory(value: number, remote: BootstrapData['launcher']): number {
  const ceiling = getMemoryCeiling(remote.maxMemoryMb)
  const minimum = Math.max(1024, remote.minMemoryMb)
  return Math.max(minimum, Math.min(ceiling, Math.round(value)))
}

function sanitizeVersionId(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_')
}

function isManagedGameRootForApp(candidate: string): boolean {
  return isManagedGameRoot(candidate, getUserGameRoot(), getBundledGameRoot())
}

function isProfileRequiredError(error: AppError): boolean {
  return error.code === 'MC_PROFILE_REQUIRED'
}

function hasUsableSessionProfile(session: AuthSession | null): boolean {
  if (!session) {
    return false
  }
  const selectedProfileId = session.minecraft.selectedProfile?.id?.trim()
  const uuid = session.minecraft.uuid?.trim()
  const availableProfiles = session.minecraft.availableProfiles
  return Boolean(
    selectedProfileId &&
      uuid &&
      Array.isArray(availableProfiles) &&
      availableProfiles.length > 0
  )
}

function assertSessionProfileUsable(session: AuthSession | null): void {
  if (!hasUsableSessionProfile(session)) {
    throw new AppError(
      'MC_PROFILE_REQUIRED',
      '你的皮肤站账号还没有游戏角色，请先在皮肤站创建角色后再启动。'
    )
  }
}

async function ensureCurrentBackend(): Promise<void> {
  if (!currentBackend) {
    currentBackend = createBackend(currentSettings.backendUrl, isDemo)
  }
}

async function refreshSession(showError = false): Promise<AuthSession | null> {
  if (!currentSession) {
    return null
  }
  try {
    await ensureCurrentBackend()
    const refreshed = await currentBackend.refresh(currentSession)
    const enriched = await enrichSessionProfile(refreshed, currentBootstrap)
    currentSession = enriched
    if (sessionStore.isPersistent()) {
      await sessionStore.save(enriched)
    } else {
      await sessionStore.setEphemeral(enriched)
    }
    return enriched
  } catch (error) {
    const appError =
      error instanceof AppError
        ? error
        : new AppError('AUTH_REFRESH_FAILED', '登录状态刷新失败，请稍后重试。')
    await logLine('auth', `Session refresh failed: ${String(error)}`)

    if (isProfileRequiredError(appError)) {
      currentSession = null
      await sessionStore.clear()
      // 启动恢复会话时也必须通知渲染层，否则只会显示“自动登录失败”，
      // 玩家无法知道自己需要去皮肤站创建角色。
      sendToRenderer(IPC.eventAuthInvalidated, {
        message:
          appError.message ||
          '该皮肤站账号还没有游戏角色，请先在皮肤站创建角色。',
        profileRequired: true
      })
      return null
    }

    if (isInvalidSessionError(appError)) {
      currentSession = null
      await sessionStore.clear()
      if (showError) {
        sendToRenderer(IPC.eventAuthInvalidated, {
          message: appError.message || '登录状态已失效，请重新登录。'
        })
      }
      return null
    }

    // Transient network/5xx failures must not log the player out. Keep the
    // encrypted session so the next launch can retry the refresh.
    if (showError) {
      throw appError
    }
    return currentSession
  }
}

async function completeExternalLogin(): Promise<AuthSession> {
  await initializeApplication()
  await ensureCurrentBackend()

  const issuerUrl = currentBootstrap.auth.oauthIssuerUrl?.trim() ?? ''
  const clientId = currentBootstrap.auth.oauthClientId?.trim() ?? ''
  if (!issuerUrl || !clientId) {
    throw new AppError(
      'OAUTH_NOT_CONFIGURED',
      '管理员尚未配置 OAuth 授权服务。'
    )
  }
  const skinSiteUrl = currentBootstrap.auth.skinSiteUrl?.trim() ?? ''
  if (!skinSiteUrl) {
    throw new AppError('OAUTH_NOT_CONFIGURED', '管理员尚未配置皮肤站地址。')
  }

  const oauth = await startYggdrasilConnectLogin({
    issuerUrl,
    clientId,
    skinSiteUrl,
    openExternal: (url) => shell.openExternal(url)
  })
  const session = await currentBackend.oauthLogin({
    accessToken: oauth.accessToken,
    refreshToken: oauth.refreshToken,
    expiresIn: oauth.expiresIn,
    launcherVersion: app.getVersion()
  })
  const enriched = await enrichSessionProfile(session, currentBootstrap)
  currentSession = enriched
  await sessionStore.save(enriched)
  return enriched
}

async function resolveGameRootDuringBootstrap(settings: LauncherSettings): Promise<{
  gameRoot: string
  warning?: string
}> {
  const configured = settings.gameRoot ? path.resolve(settings.gameRoot) : ''
  const bundledRoot = path.resolve(getBundledGameRoot())
  const userRoot = path.resolve(getUserGameRoot())
  const bundledAvailable = await pathExists(path.join(bundledRoot, 'versions'))
  const managedRoot = (candidate: string): boolean =>
    isManagedGameRoot(candidate, userRoot, bundledRoot)

  const copyBundled = async (): Promise<{
    gameRoot: string
    warning?: string
  } | null> => {
    if (!bundledAvailable) {
      return null
    }
    try {
      const copied = await materializeBundledGame((progress) => {
        emitBootstrapProgress(progress)
      })
      return copied ? { gameRoot: copied } : null
    } catch (error) {
      return {
        gameRoot: '',
        warning: `注入游戏文件失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
  }

  const materializeManagedUserRoot = async (): Promise<{
    gameRoot: string
    warning?: string
  } | null> => {
    if (bundledAvailable) {
      const copied = await copyBundled()
      if (copied?.gameRoot || copied?.warning) {
        return copied
      }
    }
    if (await pathExists(path.join(userRoot, 'versions'))) {
      return { gameRoot: userRoot }
    }
    return null
  }

  if (app.isPackaged) {
    if (configured && !managedRoot(configured)) {
      await logLine(
        'bootstrap',
        `Ignoring unmanaged packaged game root: ${configured}`
      )
    }

    const managed = await materializeManagedUserRoot()
    if (managed) {
      return managed
    }

    const detected = await detectGameRoot()
    if (detected && managedRoot(path.resolve(detected))) {
      const materialized = await materializeManagedUserRoot()
      if (materialized) {
        return materialized
      }
      return { gameRoot: path.resolve(detected) }
    }

    return {
      gameRoot: '',
      warning:
        '安装版只能使用安装包注入的游戏目录，但未能完成注入。请重新安装初芽启动器。'
    }
  }

  if (configured && (await pathExists(path.join(configured, 'versions')))) {
    if (managedRoot(configured) && bundledAvailable) {
      const repaired = await copyBundled()
      if (repaired) {
        return repaired
      }
    }
    return { gameRoot: configured }
  }

  const detected = await detectGameRoot()
  if (detected) {
    const resolvedDetection = path.resolve(detected)
    if (!managedRoot(resolvedDetection)) {
      return { gameRoot: resolvedDetection }
    }
    if (bundledAvailable) {
      const repaired = await copyBundled()
      if (repaired) {
        return repaired
      }
    }
    return { gameRoot: resolvedDetection }
  }

  if (bundledAvailable) {
    const copied = await copyBundled()
    if (copied) {
      return copied
    }
  }

  if (await pathExists(path.join(userRoot, 'versions'))) {
    return { gameRoot: userRoot }
  }

  return {
    gameRoot: '',
    warning: '未找到 .minecraft。请在设置中选择整合包目录，或将整合包放入安装器的游戏资源目录。'
  }
}

async function initializeApplication(): Promise<InitializeResult> {
  if (initPromise) {
    return initPromise
  }

  initPromise = (async () => {
    launcherConfig = await loadLauncherConfig({
      isPackaged: app.isPackaged,
      resourceRoot: getResourceRoot()
    })
    settingsStore = new SettingsStore(launcherConfig.backendUrl)
    sessionStore = new SessionStore()
    initializationWarnings = []

    let settings = await settingsStore.load()
    currentSettings = settings
    const resolvedGame = await resolveGameRootDuringBootstrap(settings)
    if (resolvedGame.gameRoot && resolvedGame.gameRoot !== settings.gameRoot) {
      settings = await settingsStore.update({ gameRoot: resolvedGame.gameRoot })
    }
    if (resolvedGame.warning) {
      initializationWarnings.push(resolvedGame.warning)
    }
    currentSettings = settings
    currentBackend = createBackend(launcherConfig.backendUrl, isDemo)

    const [bootstrap, versions, javas] = await Promise.all([
      currentBackend.bootstrap(),
      settings.gameRoot ? scanVersions(settings.gameRoot) : Promise.resolve([]),
      scanJavaInstalls(settings.javaPath || undefined)
    ])
    currentBootstrap = bootstrap
    currentVersions = versions
    currentJavas = javas

    if (bootstrap.warning) {
      initializationWarnings.push(bootstrap.warning)
    }

    const preferredVersion =
      versions.find((version) => version.folderName === settings.versionId && version.runnable) ??
      versions.find(
        (version) => version.folderName === bootstrap.launcher.defaultVersion && version.runnable
      ) ??
      versions.find((version) => version.folderName === 'Clark' && version.runnable) ??
      versions.find((version) => version.runnable) ??
      versions[0]

    const savedJava = javas.find((java) => java.path === settings.javaPath)
    const savedJavaUsable =
      savedJava &&
      savedJava.major >= bootstrap.launcher.recommendedJavaMajor &&
      (process.platform !== 'win32' || is64BitJavaArchitecture(savedJava.architecture))
    const preferredJava = savedJavaUsable
      ? savedJava
      : chooseBestJava(javas, bootstrap.launcher.recommendedJavaMajor)

    const normalizedMemory = clampMemory(settings.memoryMb, bootstrap.launcher)
    const nextSettings: Partial<LauncherSettings> = {}
    if (preferredVersion && preferredVersion.folderName !== settings.versionId) {
      nextSettings.versionId = preferredVersion.folderName
    }
    if (preferredJava && preferredJava.path !== settings.javaPath) {
      nextSettings.javaPath = preferredJava.path
    }
    if (normalizedMemory !== settings.memoryMb) {
      nextSettings.memoryMb = normalizedMemory
    }
    if (Object.keys(nextSettings).length > 0) {
      settings = await settingsStore.update(nextSettings)
    }
    currentSettings = settings

    if (!settings.gameRoot) {
      initializationWarnings.push('游戏目录尚未配置，无法启动游戏。')
    } else if (versions.length === 0) {
      initializationWarnings.push('游戏目录中没有任何可识别的版本。')
    }
    if (javas.length === 0) {
      initializationWarnings.push('未检测到 Java。请安装 Java 21 或在设置中手动选择。')
    }

    let session: AuthSession | null = null
    if (isDemo && demoAutoLogin) {
      session = await currentBackend.login({
        username: 'Aster',
        password: 'demo-only',
        remember: false
      })
      await sessionStore.setEphemeral(session)
      currentSession = session
    } else {
      const saved = await sessionStore.load()
      if (saved) {
        if (!settings.autoLogin) {
          await logLine('auth', 'Saved session ignored because automatic login is disabled')
        } else if (saved.backendUrl !== currentBackend.baseUrl && !isDemo) {
          initializationWarnings.push('认证中心地址已变化，请重新登录。')
          await sessionStore.clear()
        } else {
          const expiresAt = Date.parse(saved.sessionExpiresAt)
          if (Number.isFinite(expiresAt) && expiresAt <= Date.now() && !isDemo) {
            initializationWarnings.push('登录状态已过期，请重新登录。')
            await sessionStore.clear()
          } else {
            currentSession = saved
            session = await refreshSession(false)
            if (!session) {
              initializationWarnings.push('自动登录失败，请重新登录。')
            }
          }
        }
      }
    }

    currentStatus =
      bootstrap.source === 'fallback'
        ? fallbackStatus(
            bootstrap.server,
            bootstrap.warning ?? '无法连接初芽认证中心'
          )
        : await currentBackend.status()

    const latestLogPath = await findLatestGameLog()
    const warning = [...new Set(initializationWarnings)].filter(Boolean).join(' ')

    return {
      appInfo: appInfo(),
      settings,
      bootstrap,
      session,
      versions,
      javas,
      serverStatus: currentStatus,
      systemMemoryMb: getSystemMemoryMb(),
      latestLogPath,
      warning: warning || undefined
    }
  })()

  try {
    return await initPromise
  } catch (error) {
    initPromise = null
    throw error
  }
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.sender.id !== mainWindow.webContents.id) {
    throw new AppError('UNTRUSTED_SENDER', '拒绝来自未知窗口的请求。')
  }
}

function handle<TArgs extends unknown[], TResult>(
  channel: string,
  handler: (...args: TArgs) => Promise<TResult> | TResult
): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<IpcResponse<TResult>> => {
    try {
      assertTrustedSender(event)
      const data = await handler(...(args as TArgs))
      return { ok: true, data }
    } catch (error) {
      const shape = toErrorShape(error)
      await logLine('ipc', `${channel} failed: ${shape.code} ${shape.message}`)
      return { ok: false, error: shape }
    }
  })
}

async function updateSettings(patch: LauncherSettingsPatch): Promise<LauncherSettings> {
  await initializeApplication()
  const sanitizedPatch: LauncherSettingsPatch = {}

  if (patch.gameRoot !== undefined) {
    const gameRoot = String(patch.gameRoot).trim()
    const resolvedGameRoot = gameRoot ? path.resolve(gameRoot) : ''
    if (
      resolvedGameRoot &&
      app.isPackaged &&
      !isManagedGameRootForApp(resolvedGameRoot)
    ) {
      throw new AppError(
        'GAME_ROOT_UNMANAGED',
        '服务器专用启动器只能使用安装包注入的游戏目录。'
      )
    }
    if (
      resolvedGameRoot &&
      !(await pathExists(path.join(resolvedGameRoot, 'versions')))
    ) {
      throw new AppError(
        'INVALID_GAME_DIRECTORY',
        '所选目录不是有效的 .minecraft：其中缺少 versions 文件夹。'
      )
    }
    sanitizedPatch.gameRoot = resolvedGameRoot
  }

  if (patch.versionId !== undefined) {
    const versionId = assertSafeVersionId(patch.versionId)
    if (!currentVersions.some((version) => version.folderName === versionId)) {
      throw new AppError(
        'VERSION_NOT_SELECTED',
        '只能选择当前扫描结果中的 Minecraft 版本。'
      )
    }
    sanitizedPatch.versionId = versionId
  }

  if (patch.javaPath !== undefined) {
    const javaPath = String(patch.javaPath).trim()
    sanitizedPatch.javaPath = javaPath ? (await probeJava(javaPath)).path : ''
  }

  if (patch.memoryMb !== undefined) {
    sanitizedPatch.memoryMb = sanitizeMemoryMb(
      patch.memoryMb,
      currentSettings.memoryMb
    )
  }
  if (patch.autoLogin !== undefined) {
    sanitizedPatch.autoLogin = Boolean(patch.autoLogin)
  }
  if (patch.closeToTray !== undefined) {
    sanitizedPatch.closeToTray = Boolean(patch.closeToTray)
  }

  const next = await settingsStore.update(sanitizedPatch)
  currentSettings = next
  return next
}

async function chooseGameDirectory(): Promise<string | null> {
  if (app.isPackaged) {
    throw new AppError(
      'GAME_ROOT_UNMANAGED',
      '服务器专用启动器只能使用安装包注入的游戏目录。'
    )
  }
  const options: Electron.OpenDialogOptions = {
    title: '选择初芽整合包的 .minecraft 目录',
    properties: ['openDirectory'],
    defaultPath: currentSettings?.gameRoot || undefined
  }
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || !result.filePaths[0]) {
    return null
  }
  const selected = result.filePaths[0]
  if (!(await pathExists(path.join(selected, 'versions')))) {
    throw new AppError(
      'INVALID_GAME_DIRECTORY',
      '所选目录不是有效的 .minecraft：其中缺少 versions 文件夹。'
    )
  }
  return path.resolve(selected)
}

async function chooseJavaExecutable(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: '选择 Java 可执行文件',
    properties: ['openFile'],
    filters:
      process.platform === 'win32'
        ? [{ name: 'Java', extensions: ['exe'] }]
        : [{ name: 'Java', extensions: ['*'] }]
  }
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || !result.filePaths[0]) {
    return null
  }
  const selected = result.filePaths[0]
  const probed = await probeJava(selected)
  return probed.path
}

async function openAuthBrowser(
  url: string,
  title: string,
  flow: AuthFlow
): Promise<void> {
  let targetUrl = url?.trim()
  if (!targetUrl) {
    throw new AppError('AUTH_URL_MISSING', '管理员尚未配置注册或找回密码地址。')
  }
  if (targetUrl.startsWith('/')) {
    if (!currentBootstrap.auth.skinSiteUrl) {
      throw new AppError(
        'AUTH_URL_MISSING',
        '管理员尚未配置皮肤站地址，无法打开注册或找回密码页面。'
      )
    }
    targetUrl = new URL(targetUrl, currentBootstrap.auth.skinSiteUrl).toString()
  }
  let parsed: URL
  try {
    parsed = new URL(targetUrl)
  } catch {
    throw new AppError('AUTH_URL_INVALID', '管理员配置的皮肤站地址无效。')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError('AUTH_URL_INVALID', '皮肤站地址必须使用 http 或 https。')
  }
  if (authWindow && !authWindow.isDestroyed()) {
    authWindow.close()
  }

  const allowedOrigins = collectAuthAllowedOrigins([
    parsed.toString(),
    currentBootstrap.auth.skinSiteUrl,
    currentBootstrap.auth.yggdrasilBaseUrl,
    currentBootstrap.auth.registrationUrl,
    currentBootstrap.auth.forgotPasswordUrl
  ])

  const authBrowser = new BrowserWindow({
    width: 1080,
    height: 820,
    minWidth: 820,
    minHeight: 640,
    parent: mainWindow ?? undefined,
    title,
    backgroundColor: '#08110d',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      partition: 'persist:chuya-skin'
    }
  })
  authWindow = authBrowser
  authBrowser.setMenu(null)
  authBrowser.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) {
      void shell.openExternal(target)
    }
    return { action: 'deny' }
  })
  const guardAuthNavigation = (
    event: { preventDefault: () => void },
    target: string
  ): void => {
    if (isAllowedAuthNavigation(target, allowedOrigins)) {
      return
    }
    event.preventDefault()
    if (/^https?:\/\//i.test(target)) {
      void shell.openExternal(target)
    }
  }
  authBrowser.webContents.on('will-navigate', (event, target) => {
    guardAuthNavigation(event, target)
  })
  authBrowser.webContents.on('will-redirect', (event, target) => {
    guardAuthNavigation(event, target)
  })
  authBrowser.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
  authBrowser.once('ready-to-show', () => authBrowser.show())
  authBrowser.on('closed', () => {
    if (authWindow === authBrowser) {
      authWindow = null
      sendToRenderer(IPC.eventAuthFlowClosed, { flow })
      showMainWindow()
    }
  })
  await authBrowser.loadURL(targetUrl)
}

async function handleLaunch(input: LaunchInput): Promise<{
  pid: number
  commandPreview: string
  logPath: string
  plan: LaunchPlan['summary']
}> {
  await initializeApplication()
  if (currentBootstrap.source === 'fallback') {
    throw new AppError(
      'BACKEND_UNAVAILABLE',
      '认证中心配置未加载，已拒绝启动。请检查网络后重启启动器。'
    )
  }
  if (gameRunning || launchInProgress) {
    throw new AppError('GAME_ALREADY_RUNNING', '游戏已经在启动或运行中。')
  }
  if (!currentSession) {
    throw new AppError('AUTH_REQUIRED', '请先使用初芽皮肤站账号登录。')
  }
  assertSessionProfileUsable(currentSession)
  if (!currentSettings.gameRoot) {
    throw new AppError('GAME_ROOT_MISSING', '尚未配置 .minecraft 目录。')
  }
  if (
    app.isPackaged &&
    !isManagedGameRootForApp(currentSettings.gameRoot)
  ) {
    throw new AppError(
      'GAME_ROOT_UNMANAGED',
      '服务器专用启动器只能使用安装包注入的游戏目录。'
    )
  }

  launchInProgress = true
  emitLaunchState({
    phase: 'authenticating',
    message: '正在校验初芽通行证',
    detail: '向皮肤站刷新登录凭证'
  })

  try {
    const refreshed = await refreshSession(true)
    if (!refreshed) {
      throw new AppError('AUTH_EXPIRED', '登录状态已失效，请重新登录后再启动。')
    }
    assertSessionProfileUsable(refreshed)

    const requestedVersionId = assertSafeVersionId(input.versionId)
    let selectedVersion = currentVersions.find(
      (version) => version.folderName === requestedVersionId
    )
    if (!selectedVersion && currentSettings.gameRoot) {
      currentVersions = await scanVersions(currentSettings.gameRoot)
      selectedVersion = currentVersions.find(
        (version) => version.folderName === requestedVersionId
      )
    }
    if (!selectedVersion) {
      throw new AppError(
        'VERSION_NOT_SELECTED',
        '只能启动当前已扫描并显示的 Minecraft 版本。'
      )
    }

    const memoryMb = clampMemory(
      assertLaunchMemoryMb(input.memoryMb),
      currentBootstrap.launcher
    )
    emitLaunchState({
      phase: 'preparing',
      message: '正在整理世界档案',
      detail: '检查 Java、运行库与资源索引',
      progress: 0.22
    })

    if (!currentSettings.javaPath) {
      throw new AppError('JAVA_NOT_FOUND', '请先在设置中选择 Java 21。')
    }
    const selectedJava = await probeJava(currentSettings.javaPath)
    const recommendedJava = currentBootstrap.launcher.recommendedJavaMajor
    if (process.platform === 'win32' && !is64BitJavaArchitecture(selectedJava.architecture)) {
      throw new AppError(
        'JAVA_ARCH_UNSUPPORTED',
        `当前 Java 为 ${selectedJava.architecture || '未知架构'}（32 位），无法承载 4 GB 以上内存。请选择 64 位 Java ${recommendedJava}。`
      )
    }
    if (selectedJava.major < recommendedJava) {
      throw new AppError(
        'JAVA_TOO_OLD',
        `当前 Java ${selectedJava.major} 无法运行 Minecraft ${currentBootstrap.server.gameVersion}，请选择 Java ${recommendedJava}。`
      )
    }
    if (selectedJava.major !== recommendedJava) {
      await logLine(
        'launch',
        `Java major mismatch: selected=${selectedJava.major}, recommended=${recommendedJava}`
      )
    }

    const nativesDir = path.join(
      app.getPath('userData'),
      'natives',
      sanitizeVersionId(requestedVersionId)
    )
    await mkdir(nativesDir, { recursive: true })

    const plan = await buildLaunchPlan({
      gameRoot: currentSettings.gameRoot,
      versionId: requestedVersionId,
      javaPath: selectedJava.path,
      memoryMb,
      auth: refreshed.minecraft,
      server: {
        host: currentBootstrap.server.host,
        port: currentBootstrap.server.port,
        name: currentBootstrap.brand.serverName,
        autoConnect: currentBootstrap.server.autoConnect,
        forceExitOnEsc: currentBootstrap.server.forceExitOnEsc,
        allowMultiplayerScreen: currentBootstrap.server.allowMultiplayerScreen
      },
      authlibPath: getAuthlibInjectorPath(),
      yggdrasilBaseUrl: currentBootstrap.auth.yggdrasilBaseUrl,
      nativesDir,
      launcherName: 'ChuyaLauncher',
      launcherVersion: app.getVersion(),
      packaged: app.isPackaged
    })

    if (sessionStore.isPersistent()) {
      await sessionStore.save(refreshed)
    } else {
      await sessionStore.setEphemeral(refreshed)
    }
    currentSession = refreshed

    emitLaunchState({
      phase: 'starting',
      message: '正在进入初芽',
      detail: currentBootstrap.server.autoConnect
        ? '连接服务器，请稍候'
        : '按服务器策略启动客户端',
      progress: 0.62,
      plan: plan.summary
    })

    const bundle = await verifyServerBundle(
      currentSettings.gameRoot,
      getResourceRoot()
    )

    await verifyCompanionGuard(
      currentSettings.gameRoot,
      getResourceRoot(),
      requestedVersionId
    )

    verifyServerLaunchPlan(plan.summary, bundle.payload.clarkMods)

    const running = await gameRunner.start(plan, (code, signal) => {
      gameRunning = false
      launchInProgress = false
      updateTrayMenu()
      emitLaunchState({
        phase: 'exited',
        message: '已返回初芽启动器',
        detail:
          code === 0
            ? '游戏已正常退出'
            : signal
              ? `游戏进程已结束（${signal}）`
              : `游戏进程已结束（代码 ${String(code)}）`,
        exitCode: code
      })
      setTimeout(() => {
        showMainWindow()
      }, 700)
    })

    gameRunning = true
    updateTrayMenu()
    emitLaunchState({
      phase: 'running',
      message: '世界已就绪',
      detail: currentBootstrap.server.autoConnect
        ? '正在连接初芽服务器'
        : '客户端已启动',
      progress: 1,
      pid: running.pid,
      plan: plan.summary
    })

    setTimeout(() => {
      if (gameRunning && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.hide()
      }
    }, 1_600)

    return {
      pid: running.pid,
      commandPreview: plan.commandPreview,
      logPath: running.logPath,
      plan: plan.summary
    }
  } catch (error) {
    launchInProgress = false
    gameRunning = false
    updateTrayMenu()
    emitLaunchState({
      phase: 'error',
      message: '未能进入初芽',
      detail: error instanceof Error ? error.message : String(error)
    })
    throw error
  }
}

function registerIpcHandlers(): void {
  handle(IPC.appInitialize, () => initializeApplication())
  handle(IPC.appGetInfo, () => appInfo())

  handle(IPC.authLogin, async (input: unknown) => {
    await initializeApplication()
    if (!input || typeof input !== 'object') {
      throw new AppError('INVALID_LOGIN', '登录信息格式不正确。')
    }
    const { username, password, remember, profileId, profileName } = input as {
      username?: string
      password?: string
      remember?: boolean
      profileId?: string
      profileName?: string
    }
    if (!username?.trim() || !password) {
      throw new AppError('LOGIN_REQUIRED', '请输入皮肤站账号和密码。')
    }
    const session = await currentBackend.login({
      username: username.trim(),
      password,
      remember: Boolean(remember),
      ...(profileId?.trim() ? { profileId: profileId.trim() } : {}),
      ...(profileName?.trim() ? { profileName: profileName.trim() } : {})
    })
    const enriched = await enrichSessionProfile(session, currentBootstrap)
    currentSession = enriched
    if (remember ?? true) {
      await sessionStore.save(enriched)
    } else {
      await sessionStore.setEphemeral(enriched)
    }
    return enriched
  })

  handle(
    IPC.authImportYggdrasil,
    async (payload: unknown): Promise<AuthServerImportResult> => {
      await initializeApplication()
      if (typeof payload !== 'string' || !payload.trim()) {
        throw new AppError(
          'AUTHLIB_PAYLOAD_EMPTY',
          '没有收到外置登录按钮内容，请从皮肤站重新拖动。'
        )
      }

      let imported: ReturnType<typeof validateYggdrasilImport>
      try {
        const parsedUrl = parseAuthlibDragPayload(payload)
        imported = validateYggdrasilImport(parsedUrl, currentBootstrap.auth)
      } catch (error) {
        if (error instanceof AuthlibDragError) {
          throw new AppError(error.code, error.message)
        }
        throw error
      }

      const importedAt = new Date().toISOString()
      currentSettings = await settingsStore.update({
        externalLoginSourceUrl: imported.yggdrasilBaseUrl,
        externalLoginImportedAt: importedAt
      })
      await logLine(
        'auth',
        `Imported authlib-injector server: ${imported.yggdrasilBaseUrl}`
      )
      const session = await completeExternalLogin()
      return {
        yggdrasilBaseUrl: imported.yggdrasilBaseUrl,
        accepted: true,
        alreadyConfigured: imported.alreadyConfigured,
        importedAt,
        session
      }
    }
  )

  handle(IPC.authRetryExternalLogin, () => completeExternalLogin())

  handle(IPC.authOpenProfileManager, async () => {
    await initializeApplication()
    const skinSiteUrl = currentBootstrap.auth.skinSiteUrl?.trim() ?? ''
    if (!skinSiteUrl) {
      throw new AppError('AUTH_URL_MISSING', '管理员尚未配置皮肤站地址。')
    }

    let baseUrl: URL
    let targetUrl: URL
    try {
      baseUrl = new URL(skinSiteUrl)
      targetUrl = new URL(`${skinSiteUrl.replace(/\/+$/, '')}/user/player`)
    } catch {
      throw new AppError('AUTH_URL_INVALID', '管理员配置的皮肤站地址无效。')
    }
    if (baseUrl.protocol !== 'https:' || targetUrl.protocol !== 'https:') {
      throw new AppError('AUTH_URL_INVALID', '皮肤站地址必须使用 HTTPS。')
    }
    if (
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.origin !== targetUrl.origin
    ) {
      throw new AppError('AUTH_URL_INVALID', '皮肤站角色管理地址校验失败。')
    }
    await shell.openExternal(targetUrl.toString())
  })

  handle(IPC.authRefresh, async () => {
    await initializeApplication()
    const session = await refreshSession(true)
    if (!session) {
      throw new AppError('AUTH_EXPIRED', '登录状态已失效，请重新登录。')
    }
    return session
  })

  handle(IPC.authLogout, async () => {
    await initializeApplication()
    const session = currentSession ?? sessionStore.get()
    if (session) {
      await currentBackend.logout(session)
    }
    currentSession = null
    await sessionStore.clear()
  })

  handle(IPC.authOpenRegistration, async () => {
    await initializeApplication()
    await openAuthBrowser(
      currentBootstrap.auth.registrationUrl,
      '初芽通行证 · 注册与邮箱验证',
      'registration'
    )
  })

  handle(IPC.authOpenPasswordReset, async () => {
    await initializeApplication()
    await openAuthBrowser(
      currentBootstrap.auth.forgotPasswordUrl,
      '初芽通行证 · 找回密码',
      'password-reset'
    )
  })

  handle(IPC.authOpenAccountCenter, async () => {
    await initializeApplication()
    await openAuthBrowser(
      currentBootstrap.auth.skinSiteUrl,
      '初芽通行证 · 账户中心与邮箱验证',
      'account-center'
    )
  })

  handle(IPC.settingsGet, async () => {
    await initializeApplication()
    return currentSettings
  })

  handle(IPC.settingsUpdate, (patch: unknown) => {
    if (!patch || typeof patch !== 'object') {
      throw new AppError('INVALID_SETTINGS', '设置格式不正确。')
    }
    return updateSettings(patch as LauncherSettingsPatch)
  })

  handle(IPC.settingsChooseGameDir, () => chooseGameDirectory())
  handle(IPC.settingsChooseJava, () => chooseJavaExecutable())

  handle(IPC.gameScanVersions, async (gameRoot?: unknown) => {
    await initializeApplication()
    const target =
      typeof gameRoot === 'string' && gameRoot.trim()
        ? path.resolve(gameRoot)
        : currentSettings.gameRoot
    if (!target) {
      return []
    }
    if (app.isPackaged && !isManagedGameRootForApp(target)) {
      throw new AppError(
        'GAME_ROOT_UNMANAGED',
        '服务器专用启动器只能使用安装包注入的游戏目录。'
      )
    }
    if (!(await pathExists(path.join(target, 'versions')))) {
      throw new AppError('INVALID_GAME_DIRECTORY', '目录中缺少 versions 文件夹。')
    }
    currentVersions = await scanVersions(target)
    return currentVersions
  })

  handle(IPC.gameScanJava, async () => {
    await initializeApplication()
    currentJavas = await scanJavaInstalls(currentSettings.javaPath || undefined)
    return currentJavas
  })

  handle(IPC.gameLaunch, (input: unknown) => {
    if (!input || typeof input !== 'object') {
      throw new AppError('INVALID_LAUNCH_REQUEST', '启动参数不正确。')
    }
    return handleLaunch(input as LaunchInput)
  })

  handle(IPC.gameOpenDir, async () => {
    await initializeApplication()
    if (!currentSettings.gameRoot) {
      throw new AppError('GAME_ROOT_MISSING', '尚未配置游戏目录。')
    }
    const result = await shell.openPath(currentSettings.gameRoot)
    if (result) throw new AppError('OPEN_PATH_FAILED', result)
  })

  handle(IPC.gameOpenLogs, async () => {
    const logDirectory = getLogDirectory()
    await mkdir(logDirectory, { recursive: true })
    const result = await shell.openPath(logDirectory)
    if (result) throw new AppError('OPEN_PATH_FAILED', result)
  })

  handle(IPC.gameReadLatestLog, async (maxLines?: unknown) => {
    const lines =
      typeof maxLines === 'number' && Number.isFinite(maxLines)
        ? Math.max(1, Math.min(1_000, Math.round(maxLines)))
        : 120
    return readLatestGameLog(lines)
  })

  handle(IPC.serverRefreshStatus, async () => {
    await initializeApplication()
    currentStatus = await currentBackend.status()
    return currentStatus
  })

  handle(IPC.windowControl, (action: unknown) => {
    if (!mainWindow) return
    if (action === 'minimize') {
      mainWindow.minimize()
    } else if (action === 'toggle-maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
    } else if (action === 'close') {
      void requestWindowClose()
    }
  })
}

function updateTrayMenu(): void {
  if (!tray) {
    return
  }
  const menu = Menu.buildFromTemplate([
    {
      label: gameRunning ? '初芽 · 游戏运行中' : '打开初芽',
      click: () => showMainWindow()
    },
    { type: 'separator' },
    {
      label: gameRunning ? '退出启动器并结束游戏' : '退出启动器',
      click: () => {
        void quitApplication()
      }
    }
  ])
  tray.setContextMenu(menu)
  tray.setToolTip(gameRunning ? '初芽 · 游戏运行中' : '初芽启动器')
}

function createTray(): void {
  try {
    const icon = nativeImage
      .createFromPath(getBrandAsset('app-icon.png'))
      .resize({ width: 16, height: 16 })
    tray = new Tray(icon)
    tray.on('double-click', () => showMainWindow())
    updateTrayMenu()
  } catch (error) {
    void logLine('tray', `Unable to create tray: ${String(error)}`)
  }
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  mainWindow.show()
  mainWindow.focus()
}

async function quitApplication(): Promise<void> {
  if (isQuitting) {
    return
  }

  if (gameRunning || launchInProgress) {
    const options: Electron.MessageBoxOptions = {
      type: 'warning',
      title: '结束初芽',
      message: 'Minecraft 正在运行',
      detail: '关闭初芽启动器会同时结束游戏进程。确定要离开吗？',
      buttons: ['继续游戏', '关闭程序'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    }
    const result = mainWindow
      ? await dialog.showMessageBox(mainWindow, options)
      : await dialog.showMessageBox(options)
    if (result.response !== 1) {
      return
    }
  }

  isQuitting = true
  gameRunner.stop()
  app.quit()
}

async function requestWindowClose(): Promise<void> {
  if (!mainWindow) {
    return
  }
  if (gameRunning || launchInProgress) {
    await quitApplication()
    return
  }
  if (currentSettings?.closeToTray) {
    mainWindow.hide()
    return
  }
  await quitApplication()
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#050b09',
    title: '初芽启动器',
    icon: getBrandAsset('app-icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      devTools: !app.isPackaged
    }
  })
  mainWindow.setMenu(null)

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    if (capturePath) {
      const delay = Number(process.env.CHUYA_CAPTURE_DELAY ?? '5500')
      setTimeout(async () => {
        if (!mainWindow || mainWindow.isDestroyed()) return
        try {
          const image = await mainWindow.webContents.capturePage()
          await writeFile(capturePath, image.toPNG())
          await logLine('capture', `Saved UI screenshot to ${capturePath}`)
        } catch (error) {
          await logLine('capture', `Screenshot failed: ${String(error)}`)
        } finally {
          isQuitting = true
          app.quit()
        }
      }, Number.isFinite(delay) ? delay : 5_500)
    }
  })

  mainWindow.on('maximize', () => {
    sendToRenderer(IPC.eventWindowMaximized, true)
  })
  mainWindow.on('unmaximize', () => {
    sendToRenderer(IPC.eventWindowMaximized, false)
  })
  mainWindow.on('close', (event) => {
    if (isQuitting) {
      return
    }
    event.preventDefault()
    void requestWindowClose()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  const rendererUrl = !app.isPackaged
    ? process.env.ELECTRON_RENDERER_URL
    : undefined
  const mainNavigationPolicy = {
    packagedRendererUrl: pathToFileURL(
      path.join(__dirname, '../renderer/index.html')
    ).href,
    devServerUrl: rendererUrl
  }
  const guardMainNavigation = (
    event: { preventDefault: () => void },
    target: string
  ): void => {
    if (!isAllowedMainNavigation(target, mainNavigationPolicy)) {
      event.preventDefault()
    }
  }
  mainWindow.webContents.on('will-navigate', (event, url) => {
    guardMainNavigation(event, url)
  })
  mainWindow.webContents.on('will-redirect', (event, url) => {
    guardMainNavigation(event, url)
  })
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  if (rendererUrl) {
    void mainWindow.loadURL(rendererUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    showMainWindow()
  })

  app.whenReady().then(() => {
    registerIpcHandlers()
    createMainWindow()
    createTray()
    void initializeApplication().catch((error) => {
      void logLine('bootstrap', `Initialization failed: ${String(error)}`)
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow()
      } else {
        showMainWindow()
      }
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
    gameRunner.stop()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit()
    }
  })
}
