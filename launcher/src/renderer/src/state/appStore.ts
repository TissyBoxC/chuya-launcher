import { create } from 'zustand'
import { decodeBridgeError } from '../../../shared/bridge-error'
import type {
  AppInfo,
  AuthSession,
  BootstrapData,
  BootstrapProgress,
  JavaInstall,
  LaunchState,
  LauncherSettings,
  LauncherSettingsPatch,
  MinecraftProfile,
  ServerStatus,
  VersionInfo
} from '../../../shared/types'

export type Page = 'home' | 'announcements' | 'profile' | 'settings'
export type AppPhase = 'booting' | 'login' | 'main'

export interface ToastItem {
  id: number
  tone: 'success' | 'error' | 'info'
  title: string
  message?: string
}

export interface ProfileGate {
  source: 'password' | 'external' | 'session'
  message: string
}

interface AppState {
  phase: AppPhase
  page: Page
  appInfo: AppInfo | null
  bootstrap: BootstrapData | null
  settings: LauncherSettings | null
  session: AuthSession | null
  versions: VersionInfo[]
  javas: JavaInstall[]
  serverStatus: ServerStatus | null
  systemMemoryMb: number
  bootMessage: string
  bootstrapProgress: BootstrapProgress | null
  appWarning: string | null
  loginError: string | null
  loginBusy: boolean
  externalLoginBusy: boolean
  externalLoginStage: string | null
  profileGate: ProfileGate | null
  profileChoices: MinecraftProfile[] | null
  authNotice: string | null
  launching: LaunchState | null
  launchError: string | null
  isMaximized: boolean
  toasts: ToastItem[]
  latestLog: string
  logLoading: boolean
  initialize: () => Promise<void>
  login: (
    username: string,
    password: string,
    remember: boolean,
    profileId?: string
  ) => Promise<void>
  clearProfileChoices: () => void
  importYggdrasil: (payload: string) => Promise<void>
  retryExternalLogin: () => Promise<void>
  openProfileManager: () => Promise<void>
  clearProfileGate: () => void
  logout: () => Promise<void>
  setPage: (page: Page) => void
  updateSettings: (patch: LauncherSettingsPatch) => Promise<void>
  selectVersion: (versionId: string) => Promise<void>
  selectJava: (javaPath: string) => Promise<void>
  chooseGameDir: () => Promise<void>
  chooseJava: () => Promise<void>
  rescanVersions: () => Promise<void>
  rescanJava: () => Promise<void>
  refreshStatus: () => Promise<void>
  openRegistration: () => Promise<void>
  openPasswordReset: () => Promise<void>
  openAccountCenter: () => Promise<void>
  launch: () => Promise<void>
  dismissLaunchError: () => void
  readLog: () => Promise<void>
  openGameDir: () => Promise<void>
  openLogs: () => Promise<void>
  setLoginError: (error: string | null) => void
  clearAuthNotice: () => void
  toast: (tone: ToastItem['tone'], title: string, message?: string) => void
  dismissToast: (id: number) => void
}

let eventsBound = false
let toastSequence = 0
let initializationStarted = false

function errorMessage(error: unknown): string {
  const bridgeError = decodeBridgeError(error)
  if (bridgeError) {
    return bridgeError.message
  }
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === 'string') {
    return error
  }
  return '发生未知错误。'
}

function errorCode(error: unknown): string {
  const bridgeError = decodeBridgeError(error)
  if (bridgeError) {
    return bridgeError.code
  }
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '')
  }
  return ''
}

function errorDetails(error: unknown): unknown {
  const bridgeError = decodeBridgeError(error)
  if (bridgeError) {
    return bridgeError.details
  }
  if (error && typeof error === 'object' && 'details' in error) {
    return (error as { details?: unknown }).details
  }
  return undefined
}

const PROFILE_REQUIRED_MESSAGE =
  '当前皮肤站账号还没有游戏角色，请先在皮肤站创建角色。'

function sessionHasProfile(session: AuthSession | null | undefined): boolean {
  const minecraft = session?.minecraft
  return Boolean(
    minecraft?.selectedProfile?.id &&
      minecraft?.selectedProfile?.name &&
      (minecraft.availableProfiles?.length ?? 0) > 0
  )
}

function profilesFromDetails(details: unknown): MinecraftProfile[] {
  let value = details
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return []
    }
  }
  if (!value || typeof value !== 'object') {
    return []
  }
  const raw = (value as { availableProfiles?: unknown }).availableProfiles
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') {
      return []
    }
    const record = item as { id?: unknown; name?: unknown }
    const id = typeof record.id === 'string' ? record.id.replace(/-/g, '').toLowerCase() : ''
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    return /^[0-9a-f]{32}$/.test(id) && name ? [{ id, name }] : []
  })
}

export const useAppStore = create<AppState>((set, get) => {
  const toast = (tone: ToastItem['tone'], title: string, message?: string): void => {
    const id = ++toastSequence
    set((state) => ({
      toasts: [...state.toasts, { id, tone, title, message }]
    }))
    window.setTimeout(() => {
      get().dismissToast(id)
    }, tone === 'error' ? 7_500 : 4_500)
  }

  const bindEvents = (): void => {
    if (eventsBound || !window.chuya) {
      return
    }
    eventsBound = true

    window.chuya.events.onGameState(({ state }) => {
      if (state.phase === 'exited') {
        set({
          launching: null,
          launchError: null
        })
        toast('info', '已返回初芽', state.detail)
        void get().refreshStatus()
      } else if (state.phase === 'error') {
        set({
          launching: state,
          launchError: state.detail ?? state.message
        })
      } else {
        set({ launching: state })
      }
    })

    window.chuya.events.onBootstrapProgress((progress) => {
      const percent = Math.round(progress.progress * 100)
      set({
        bootstrapProgress: progress,
        bootMessage: progress.done
          ? '游戏文件准备完成'
          : progress.error
            ? '游戏文件准备失败'
            : `正在注入游戏文件 ${percent}%`
      })
    })

    window.chuya.events.onAuthInvalidated((event) => {
      if (event.profileRequired) {
        set({
          phase: 'login',
          session: null,
          launching: null,
          loginError: null,
          loginBusy: false,
          externalLoginBusy: false,
          externalLoginStage: null,
          profileGate: { source: 'session', message: event.message },
          profileChoices: null
        })
        return
      }
      set({
        phase: 'login',
        session: null,
        authNotice: event.message,
        launching: null,
        profileChoices: null
      })
    })

    window.chuya.events.onAuthFlowClosed(({ flow }) => {
      if (get().phase !== 'login') {
        return
      }
      const message =
        flow === 'registration'
          ? '注册窗口已关闭。完成邮箱验证后，请返回这里使用新账号登录。'
          : flow === 'password-reset'
            ? '密码重置窗口已关闭，请使用新密码重新登录。'
            : '账户中心已关闭。完成邮箱验证后，可返回这里继续登录。'
      set({ authNotice: message })
    })

    window.chuya.events.onWindowMaximized((maximized) => {
      set({ isMaximized: maximized })
    })
  }

  const commitExternalSession = (session: AuthSession): void => {
    set({
      session,
      phase: 'main',
      page: 'home',
      loginBusy: false,
      loginError: null,
      externalLoginBusy: false,
      externalLoginStage: null,
      profileGate: null,
      profileChoices: null,
      authNotice: null,
      appWarning: null
    })
    toast('success', '欢迎回到初芽', `${session.user.name}，外置登录已完成。`)
    void get().refreshStatus()
  }

  const applyExternalLoginFailure = (error: unknown): void => {
    const code = errorCode(error)
    const message = errorMessage(error)
    if (code === 'MC_PROFILE_REQUIRED') {
      set({
        session: null,
        phase: 'login',
        launching: null,
        loginBusy: false,
        loginError: null,
        profileGate: { source: 'external', message },
        profileChoices: null
      })
      return
    }
    if (code === 'AUTH_CANCELLED') {
      toast('info', '已取消外置登录', message)
      return
    }
    toast('error', '无法完成外置登录', message)
  }

  return {
    phase: 'booting',
    page: 'home',
    appInfo: null,
    bootstrap: null,
    settings: null,
    session: null,
    versions: [],
    javas: [],
    serverStatus: null,
    systemMemoryMb: 16_384,
    bootMessage: '正在唤醒初芽',
    bootstrapProgress: null,
    appWarning: null,
    loginError: null,
    loginBusy: false,
    externalLoginBusy: false,
    externalLoginStage: null,
    profileGate: null,
    profileChoices: null,
    authNotice: null,
    launching: null,
    launchError: null,
    isMaximized: false,
    toasts: [],
    latestLog: '',
    logLoading: false,

    initialize: async () => {
      if (initializationStarted) {
        return
      }
      initializationStarted = true
      bindEvents()
      const minimumSplash = new Promise((resolve) => window.setTimeout(resolve, 2_100))

      try {
        const result = await window.chuya.app.initialize()
        await minimumSplash
        const restoredSession = result.session
        const restoredProfileReady = sessionHasProfile(restoredSession)
        const restoredProfileGate =
          restoredSession && !restoredProfileReady
            ? { source: 'session' as const, message: PROFILE_REQUIRED_MESSAGE }
            : null
        const session = restoredProfileReady ? restoredSession : null
        set({
          phase: session ? 'main' : 'login',
          appInfo: result.appInfo,
          bootstrap: result.bootstrap,
          settings: result.settings,
          session,
          versions: result.versions,
          javas: result.javas,
          serverStatus: result.serverStatus,
          systemMemoryMb: result.systemMemoryMb,
          bootMessage: session ? '正在打开世界档案' : '档案已就绪',
          appWarning: result.warning ?? null,
          authNotice: result.warning ?? null,
          profileGate: restoredProfileGate ?? (session ? null : get().profileGate),
          profileChoices: null
        })
        if (result.warning) {
          toast('info', '启动提示', result.warning)
        }
      } catch (error) {
        await minimumSplash
        set({
          phase: 'login',
          loginError: errorMessage(error),
          bootMessage: '初始化失败'
        })
      }
    },

    login: async (username, password, remember, profileId) => {
      set({
        loginBusy: true,
        loginError: null,
        authNotice: null,
        profileChoices: null
      })
      try {
        const session = await window.chuya.auth.login({
          username,
          password,
          remember,
          ...(profileId ? { profileId } : {})
        })
        if (!sessionHasProfile(session)) {
          set({
            session: null,
            phase: 'login',
            loginBusy: false,
            loginError: null,
            profileGate: {
              source: 'password',
              message: PROFILE_REQUIRED_MESSAGE
            },
            profileChoices: null
          })
          return
        }
        set({
          session,
          phase: 'main',
          page: 'home',
          loginBusy: false,
          loginError: null,
          profileGate: null,
          appWarning: null,
          profileChoices: null
        })
        toast('success', '欢迎回到初芽', `${session.user.name}，根系已为你开启。`)
        void get().refreshStatus()
      } catch (error) {
        const code = errorCode(error)
        if (code === 'MC_PROFILE_REQUIRED') {
          set({
            loginBusy: false,
            loginError: null,
            profileGate: {
              source: 'password',
              message: errorMessage(error)
            },
            profileChoices: null
          })
          return
        }
        const profiles =
          code === 'MC_PROFILE_SELECTION_REQUIRED'
            ? profilesFromDetails(errorDetails(error))
            : []
        if (profiles.length > 0) {
          set({
            loginBusy: false,
            loginError: null,
            profileGate: null,
            profileChoices: profiles
          })
          return
        }
        set({
          loginBusy: false,
          loginError: errorMessage(error),
          profileGate: null
        })
      }
    },

    clearProfileChoices: () => set({ profileChoices: null }),

    importYggdrasil: async (payload) => {
      set({
        externalLoginBusy: true,
        externalLoginStage: '正在连接皮肤站并自动完成登录…',
        loginError: null,
        loginBusy: false,
        profileGate: null,
        profileChoices: null,
        authNotice: null
      })
      try {
        const result = await window.chuya.auth.importYggdrasil(payload)
        if (!sessionHasProfile(result.session)) {
          set({
            session: null,
            phase: 'login',
            launching: null,
            loginError: null,
            profileGate: {
              source: 'external',
              message: PROFILE_REQUIRED_MESSAGE
            },
            profileChoices: null
          })
          return
        }
        commitExternalSession(result.session)
      } catch (error) {
        applyExternalLoginFailure(error)
      } finally {
        set({ externalLoginBusy: false, externalLoginStage: null })
        void window.chuya.settings
          .get()
          .then((settings) => set({ settings }))
          .catch(() => undefined)
      }
    },

    retryExternalLogin: async () => {
      set({
        externalLoginBusy: true,
        externalLoginStage: '正在重新检测游戏角色…',
        loginError: null,
        loginBusy: false
      })
      try {
        const session = await window.chuya.auth.retryExternalLogin()
        if (!sessionHasProfile(session)) {
          set({
            session: null,
            phase: 'login',
            launching: null,
            loginError: null,
            profileGate: {
              source: 'external',
              message: PROFILE_REQUIRED_MESSAGE
            },
            profileChoices: null
          })
          return
        }
        commitExternalSession(session)
      } catch (error) {
        applyExternalLoginFailure(error)
      } finally {
        set({ externalLoginBusy: false, externalLoginStage: null })
      }
    },

    openProfileManager: async () => {
      try {
        await window.chuya.auth.openProfileManager()
        toast(
          'info',
          '已打开角色管理',
          '在皮肤站创建角色后，回到启动器点击“重新检测”。'
        )
      } catch (error) {
        toast('error', '无法打开角色管理', errorMessage(error))
      }
    },

    clearProfileGate: () => set({ profileGate: null }),

    logout: async () => {
      try {
        await window.chuya.auth.logout()
      } catch {
        // The local session is cleared by the main process regardless.
      }
      set({
        session: null,
        phase: 'login',
        launching: null,
        loginError: null,
        profileChoices: null,
        profileGate: null,
        externalLoginBusy: false,
        externalLoginStage: null,
        page: 'home'
      })
    },

    setPage: (page) => set({ page }),

    updateSettings: async (patch) => {
      const settings = await window.chuya.settings.update(patch)
      set({ settings })
    },

    selectVersion: async (versionId) => {
      try {
        await get().updateSettings({ versionId })
      } catch (error) {
        toast('error', '无法切换版本', errorMessage(error))
      }
    },

    selectJava: async (javaPath) => {
      try {
        await get().updateSettings({ javaPath })
      } catch (error) {
        toast('error', '无法切换 Java', errorMessage(error))
      }
    },

    chooseGameDir: async () => {
      try {
        const selected = await window.chuya.settings.chooseGameDir()
        if (!selected) return
        const settings = await window.chuya.settings.update({ gameRoot: selected })
        const versions = await window.chuya.game.scanVersions(selected)
        const defaultVersionId = get().bootstrap?.launcher.defaultVersion
        const preferred =
          versions.find(
            (version) =>
              version.runnable && version.folderName === defaultVersionId
          ) ??
          versions.find((version) => version.runnable) ??
          versions[0]
        const updatedSettings = preferred
          ? await window.chuya.settings.update({ versionId: preferred.folderName })
          : settings
        set({
          settings: updatedSettings,
          versions,
          appWarning: versions.some((version) => version.runnable)
            ? null
            : '所选目录中没有可启动的版本。'
        })
        toast('success', '游戏目录已更新', selected)
      } catch (error) {
        toast('error', '切换游戏目录失败', errorMessage(error))
      }
    },

    chooseJava: async () => {
      try {
        const selected = await window.chuya.settings.chooseJava()
        if (!selected) return
        const settings = await window.chuya.settings.update({ javaPath: selected })
        const javas = await window.chuya.game.scanJava()
        set({ settings, javas })
        toast('success', 'Java 已切换', selected)
      } catch (error) {
        toast('error', 'Java 不可用', errorMessage(error))
      }
    },

    rescanVersions: async () => {
      try {
        const versions = await window.chuya.game.scanVersions()
        const currentVersionId = get().settings?.versionId
        const defaultVersionId = get().bootstrap?.launcher.defaultVersion
        const preferred =
          versions.find(
            (version) =>
              version.runnable && version.folderName === currentVersionId
          ) ??
          versions.find(
            (version) =>
              version.runnable && version.folderName === defaultVersionId
          ) ??
          versions.find((version) => version.runnable) ??
          versions[0]
        let settings = get().settings
        if (preferred && settings?.versionId !== preferred.folderName) {
          settings = await window.chuya.settings.update({
            versionId: preferred.folderName
          })
        }
        set({ versions, settings })
        toast('success', '版本扫描完成', `发现 ${versions.length} 个版本`)
      } catch (error) {
        toast('error', '版本扫描失败', errorMessage(error))
      }
    },

    rescanJava: async () => {
      try {
        const javas = await window.chuya.game.scanJava()
        set({ javas })
        toast('success', 'Java 扫描完成', `发现 ${javas.length} 个 Java`)
      } catch (error) {
        toast('error', 'Java 扫描失败', errorMessage(error))
      }
    },

    refreshStatus: async () => {
      try {
        const status = await window.chuya.server.refreshStatus()
        set({ serverStatus: status })
      } catch (error) {
        set((state) => ({
          serverStatus: state.serverStatus
            ? { ...state.serverStatus, online: false, error: errorMessage(error) }
            : null
        }))
      }
    },

    openRegistration: async () => {
      try {
        await window.chuya.auth.openRegistration()
      } catch (error) {
        toast('error', '无法打开注册页面', errorMessage(error))
      }
    },

    openPasswordReset: async () => {
      try {
        await window.chuya.auth.openPasswordReset()
      } catch (error) {
        toast('error', '无法打开找回密码页面', errorMessage(error))
      }
    },

    openAccountCenter: async () => {
      try {
        await window.chuya.auth.openAccountCenter()
      } catch (error) {
        toast('error', '无法打开账户中心', errorMessage(error))
      }
    },

    launch: async () => {
      const { session, settings, bootstrap, launching } = get()
      if (launching && !['error', 'exited'].includes(launching.phase)) {
        return
      }
      if (!session) {
        set({
          phase: 'login',
          loginError: '请先登录初芽通行证。'
        })
        return
      }
      if (!sessionHasProfile(session)) {
        set({
          phase: 'login',
          session: null,
          launching: null,
          profileGate: {
            source: 'session',
            message: PROFILE_REQUIRED_MESSAGE
          },
          profileChoices: null
        })
        return
      }
      if (!settings || !bootstrap) {
        return
      }
      if (!settings.gameRoot) {
        set({ launchError: '尚未配置 .minecraft 游戏目录。' })
        return
      }
      if (!settings.javaPath) {
        set({ launchError: '尚未选择 Java 运行环境。' })
        return
      }
      if (bootstrap.source === 'fallback') {
        set({
          launchError: '认证中心配置未加载，已拒绝启动。请检查网络后重启启动器。'
        })
        return
      }
      if (!bootstrap.auth.yggdrasilBaseUrl) {
        set({
          launchError:
            '管理员尚未配置外置登录地址，暂时无法启动游戏。请在管理台完成 Yggdrasil 配置。'
        })
        return
      }

      set({
        launchError: null,
        launching: {
          phase: 'checking',
          message: '正在准备启程',
          detail: '检查版本、Java 与登录状态'
        }
      })

      try {
        await window.chuya.game.launch({
          versionId: settings.versionId,
          memoryMb: settings.memoryMb
        })
        try {
          const [persistedSettings, javas] = await Promise.all([
            window.chuya.settings.get(),
            window.chuya.game.scanJava()
          ])
          set({ settings: persistedSettings, javas })
        } catch {
          // Launch already succeeded; post-launch refresh failures are non-fatal.
        }
      } catch (error) {
        const message = errorMessage(error)
        const code = errorCode(error)
        if (code === 'MC_PROFILE_REQUIRED') {
          set({
            session: null,
            phase: 'login',
            launching: null,
            launchError: null,
            loginError: null,
            profileGate: { source: 'session', message },
            profileChoices: null
          })
          return
        }
        if (code.startsWith('AUTH')) {
          set({
            session: null,
            phase: 'login',
            launching: null,
            authNotice: message
          })
          return
        }
        set({
          launchError: message,
          launching: {
            phase: 'error',
            message: '未能进入初芽',
            detail: message
          }
        })
      }
    },

    dismissLaunchError: () => set({ launchError: null, launching: null }),

    readLog: async () => {
      set({ logLoading: true })
      try {
        const log = await window.chuya.game.readLatestLog(260)
        set({ latestLog: log, logLoading: false })
      } catch (error) {
        set({ logLoading: false })
        toast('error', '读取日志失败', errorMessage(error))
      }
    },

    openGameDir: async () => {
      try {
        await window.chuya.game.openGameDir()
      } catch (error) {
        toast('error', '无法打开目录', errorMessage(error))
      }
    },

    openLogs: async () => {
      try {
        await window.chuya.game.openLogs()
      } catch (error) {
        toast('error', '无法打开日志目录', errorMessage(error))
      }
    },

    setLoginError: (loginError) => set({ loginError }),
    clearAuthNotice: () => set({ authNotice: null }),
    toast,
    dismissToast: (id) => {
      set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }))
    }
  }
})
