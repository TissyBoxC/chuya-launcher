export interface BrandConfig {
  serverName: string
  englishName: string
  season: string
  tagline: string
  description: string
  siteUrl?: string
}

export interface ServerConfig {
  host: string
  port: number
  displayAddress: string
  gameVersion: string
  loader: string
  loaderVersion?: string
  autoConnect: boolean
  forceExitOnEsc: boolean
  allowMultiplayerScreen: boolean
}

export interface AuthPublicConfig {
  yggdrasilBaseUrl: string
  registrationUrl: string
  forgotPasswordUrl: string
  skinSiteUrl: string
  oauthIssuerUrl: string
  oauthClientId: string
}

export interface LauncherRemoteConfig {
  defaultVersion: string
  gameVersion: string
  recommendedJavaMajor: number
  minMemoryMb: number
  maxMemoryMb: number
  autoConnect: boolean
  forceExitOnEsc: boolean
  allowMultiplayerScreen: boolean
}

export interface Announcement {
  id: string
  title: string
  summary: string
  body: string
  category: string
  publishedAt: string
  pinned?: boolean
  version?: string
}

export interface BootstrapData {
  brand: BrandConfig
  server: ServerConfig
  auth: AuthPublicConfig
  launcher: LauncherRemoteConfig
  announcements: Announcement[]
  backendUrl: string
  fetchedAt: string
  source: 'remote' | 'fallback'
  warning?: string
}

export interface ServerStatus {
  online: boolean
  host: string
  port: number
  playersOnline: number
  playersMax: number
  latencyMs: number | null
  version: string
  motd: string
  favicon?: string
  checkedAt: string
  error?: string
}

export interface UserProfile {
  id: string
  uuid: string
  name: string
  displayName?: string
  avatarUrl?: string
  skinUrl?: string
  skinDataUrl?: string
  capeUrl?: string
  banned?: boolean
}

export interface MinecraftCredentials {
  accessToken: string
  clientToken: string
  uuid: string
  username: string
  userType: string
  xuid?: string
  clientId?: string
  selectedProfile?: MinecraftProfile
  availableProfiles?: MinecraftProfile[]
}

export interface MinecraftProfile {
  id: string
  name: string
}

export interface AuthSession {
  sessionToken: string
  sessionExpiresAt: string
  user: UserProfile
  minecraft: MinecraftCredentials
  backendUrl: string
}

export interface LoginInput {
  username: string
  password: string
  remember: boolean
  profileId?: string
  profileName?: string
}

export interface AuthServerImportResult {
  yggdrasilBaseUrl: string
  accepted: true
  alreadyConfigured: boolean
  importedAt: string
  session: AuthSession
}

export interface OAuthLoginInput {
  accessToken: string
  refreshToken: string
  expiresIn?: number
  launcherVersion?: string
}

export type VersionLoader = 'NeoForge' | 'Forge' | 'Fabric' | 'Quilt' | 'Vanilla' | 'Unknown'

export interface VersionInfo {
  id: string
  folderName: string
  mcVersion: string
  loader: VersionLoader
  loaderVersion?: string
  type: string
  mainClass: string
  javaMajor: number
  gameDir: string
  isolated: boolean
  modCount: number
  clientJar: string
  runnable: boolean
  problem?: string
}

export interface JavaInstall {
  path: string
  version: string
  major: number
  architecture: string
  vendor?: string
  source: string
}

export interface LauncherSettings {
  backendUrl: string
  gameRoot: string
  versionId: string
  javaPath: string
  memoryMb: number
  autoLogin: boolean
  closeToTray: boolean
  externalLoginSourceUrl: string
  externalLoginImportedAt: string
}

export type LauncherSettingsPatch = Partial<Omit<LauncherSettings, 'backendUrl'>>

export interface LaunchInput {
  versionId: string
  memoryMb: number
}

export interface LaunchPlanSummary {
  versionId: string
  mcVersion: string
  loader: string
  mainClass: string
  gameDir: string
  javaMajor: number
  libraryCount: number
  modCount: number
  commandPreview: string
}

export interface LaunchResult {
  pid: number
  commandPreview: string
  logPath: string
  plan: LaunchPlanSummary
}

export type LaunchPhase =
  | 'checking'
  | 'authenticating'
  | 'preparing'
  | 'starting'
  | 'running'
  | 'exited'
  | 'error'

export interface LaunchState {
  phase: LaunchPhase
  message: string
  detail?: string
  progress?: number
  pid?: number
  exitCode?: number | null
  plan?: LaunchPlanSummary
}

export interface BootstrapProgress {
  copiedBytes: number
  totalBytes: number
  currentFile: string
  progress: number
  done: boolean
  error?: string
}

export interface AppInfo {
  name: string
  version: string
  electronVersion: string
  platform: string
  arch: string
  packaged: boolean
  demoMode: boolean
}

export interface InitializeResult {
  appInfo: AppInfo
  settings: LauncherSettings
  bootstrap: BootstrapData
  session: AuthSession | null
  versions: VersionInfo[]
  javas: JavaInstall[]
  serverStatus: ServerStatus
  systemMemoryMb: number
  latestLogPath: string | null
  warning?: string
}

export interface GameStateEvent {
  state: LaunchState
}

export interface AuthInvalidatedEvent {
  message: string
  profileRequired?: boolean
}

export type AuthFlow = 'registration' | 'password-reset' | 'account-center'

export interface AuthFlowClosedEvent {
  flow: AuthFlow
}

export type WindowAction = 'minimize' | 'toggle-maximize' | 'close'

export interface AppErrorShape {
  code: string
  message: string
  details?: unknown
}

export type IpcResponse<T> =
  | {
      ok: true
      data: T
    }
  | {
      ok: false
      error: AppErrorShape
    }

export interface ChuyaBridge {
  app: {
    initialize: () => Promise<InitializeResult>
    getInfo: () => Promise<AppInfo>
  }
  auth: {
    login: (input: LoginInput) => Promise<AuthSession>
    refresh: () => Promise<AuthSession>
    logout: () => Promise<void>
    importYggdrasil: (payload: string) => Promise<AuthServerImportResult>
    retryExternalLogin: () => Promise<AuthSession>
    openProfileManager: () => Promise<void>
    openRegistration: () => Promise<void>
    openPasswordReset: () => Promise<void>
    openAccountCenter: () => Promise<void>
  }
  settings: {
    get: () => Promise<LauncherSettings>
    update: (patch: LauncherSettingsPatch) => Promise<LauncherSettings>
    chooseGameDir: () => Promise<string | null>
    chooseJava: () => Promise<string | null>
  }
  game: {
    scanVersions: (gameRoot?: string) => Promise<VersionInfo[]>
    scanJava: () => Promise<JavaInstall[]>
    launch: (input: LaunchInput) => Promise<LaunchResult>
    openGameDir: () => Promise<void>
    openLogs: () => Promise<void>
    readLatestLog: (maxLines?: number) => Promise<string>
  }
  server: {
    refreshStatus: () => Promise<ServerStatus>
  }
  window: {
    control: (action: WindowAction) => Promise<void>
  }
  events: {
    onGameState: (listener: (event: GameStateEvent) => void) => () => void
    onBootstrapProgress: (listener: (event: BootstrapProgress) => void) => () => void
    onAuthInvalidated: (listener: (event: AuthInvalidatedEvent) => void) => () => void
    onAuthFlowClosed: (listener: (event: AuthFlowClosedEvent) => void) => () => void
    onWindowMaximized: (listener: (maximized: boolean) => void) => () => void
  }
}
