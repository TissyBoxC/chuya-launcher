import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  Announcement,
  AuthSession,
  BootstrapData,
  LoginInput,
  MinecraftProfile,
  OAuthLoginInput,
  ServerStatus,
  UserProfile
} from '../shared/types'
import { AppError } from './errors'
import { logLine } from './logger'
import {
  formatServerAddress,
  normalizeServerHost,
  normalizeServerPort
} from './validation'
import { isPrivateOrReservedHost } from '../shared/host-policy'
import {
  CHUYA_FORGOT_PASSWORD_URL,
  CHUYA_OAUTH_CLIENT_ID,
  CHUYA_OAUTH_ISSUER_URL,
  CHUYA_REGISTRATION_URL,
  CHUYA_SERVER_HOST,
  CHUYA_SERVER_PORT,
  CHUYA_SKIN_SITE_URL,
  CHUYA_YGGDRASIL_URL
} from '../shared/endpoints'

type UnknownRecord = Record<string, unknown>

export interface BackendProvider {
  readonly demo: boolean
  readonly baseUrl: string
  bootstrap(): Promise<BootstrapData>
  status(): Promise<ServerStatus>
  login(input: LoginInput): Promise<AuthSession>
  oauthLogin(input: OAuthLoginInput): Promise<AuthSession>
  refresh(session: AuthSession): Promise<AuthSession>
  logout(session: AuthSession): Promise<void>
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function objectAt(value: unknown): UnknownRecord {
  return isRecord(value) ? value : {}
}

function unwrapData(value: unknown): UnknownRecord {
  if (!isRecord(value)) {
    return {}
  }
  if (isRecord(value.data)) {
    return value.data
  }
  return value
}

function stringAt(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function numberAt(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  return fallback
}

function nullableNumberAt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const parsed = numberAt(value, Number.NaN)
  return Number.isFinite(parsed) ? parsed : null
}

function boolAt(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

function parseLoader(value: string): string {
  const normalized = value.toLowerCase()
  if (normalized.includes('neoforge')) return 'NeoForge'
  if (normalized.includes('forge')) return 'Forge'
  if (normalized.includes('fabric')) return 'Fabric'
  if (normalized.includes('quilt')) return 'Quilt'
  return value || 'NeoForge'
}

function makeSummary(body: string): string {
  const compact = body.replace(/\s+/g, ' ').trim()
  return compact.length > 120 ? `${compact.slice(0, 118)}…` : compact
}

function fallbackBootstrap(backendUrl: string, warning?: string): BootstrapData {
  const host = normalizeServerHost(
    process.env.CHUYA_SERVER_HOST,
    CHUYA_SERVER_HOST
  )
  const port = normalizeServerPort(process.env.CHUYA_SERVER_PORT, CHUYA_SERVER_PORT)
  const registrationUrl =
    process.env.CHUYA_REGISTRATION_URL?.trim() || CHUYA_REGISTRATION_URL
  const forgotPasswordUrl =
    process.env.CHUYA_FORGOT_PASSWORD_URL?.trim() || CHUYA_FORGOT_PASSWORD_URL

  return {
    brand: {
      serverName: '初芽',
      englishName: 'SPROUT',
      season: 'SEASON 01 · 科技冒险',
      tagline: '在机械与藤蔓之间，重写世界的生长法则。',
      description:
        '一座被古老根系与失控机械共同占据的世界。与同伴建立聚落，驯服科技，让新芽再次覆盖大地。'
    },
    server: {
      host,
      port,
      displayAddress: formatServerAddress(host, port),
      gameVersion: '1.21.1',
      loader: 'NeoForge',
      loaderVersion: '21.1.268',
      autoConnect: true,
      forceExitOnEsc: true,
      allowMultiplayerScreen: false
    },
    auth: {
      yggdrasilBaseUrl: normalizeUrl(
        process.env.CHUYA_YGGDRASIL_URL ?? CHUYA_YGGDRASIL_URL
      ),
      registrationUrl,
      forgotPasswordUrl,
      skinSiteUrl: normalizeUrl(
        process.env.CHUYA_SKIN_SITE_URL ?? CHUYA_SKIN_SITE_URL
      ),
      oauthIssuerUrl: normalizeUrl(
        process.env.CHUYA_OAUTH_ISSUER_URL?.trim() || CHUYA_OAUTH_ISSUER_URL
      ),
      oauthClientId:
        process.env.CHUYA_OAUTH_CLIENT_ID?.trim() || CHUYA_OAUTH_CLIENT_ID
    },
    launcher: {
      defaultVersion: process.env.CHUYA_DEFAULT_VERSION ?? '',
      gameVersion: '1.21.1',
      recommendedJavaMajor: 21,
      minMemoryMb: 2048,
      maxMemoryMb: 32768,
      autoConnect: true,
      forceExitOnEsc: true,
      allowMultiplayerScreen: false
    },
    announcements: [
      {
        id: 'offline-welcome',
        title: '世界正在等待新的生长',
        summary: '管理端尚未连接，这里暂时显示本地欢迎公告。',
        body:
          '启动器当前无法读取远端公告。请确认初芽管理服务已启动，并在管理台中完成服务器地址与皮肤站配置。',
        category: '系统',
        publishedAt: new Date().toISOString()
      }
    ],
    backendUrl,
    fetchedAt: new Date().toISOString(),
    source: 'fallback',
    warning
  }
}

function assertRemoteServerHost(
  rawHost: string,
  normalizedHost: string,
  packaged: boolean
): void {
  // A missing server block is valid for a general-purpose launcher: users may
  // launch any local version without using the companion mod.  A non-empty but
  // malformed address is still rejected so a typo cannot silently disable the
  // managed auto-connect policy.
  if (!rawHost) {
    return
  }
  if (!normalizedHost) {
    throw new AppError(
      'BOOTSTRAP_SERVER_INVALID',
      '远端配置的服务器地址无效，已拒绝自动连接。'
    )
  }
  if (packaged && isPrivateOrReservedHost(normalizedHost)) {
    throw new AppError(
      'BOOTSTRAP_SERVER_INVALID',
      '远端配置的服务器地址指向回环、未指定或私网目标，已拒绝启动。'
    )
  }
}

function assertPackagedAuthUrl(value: string, label: string): void {
  if (!value) {
    return
  }
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new AppError(
      'BOOTSTRAP_AUTH_INVALID',
      `远端配置的${label}不是有效 URL，已拒绝启动。`
    )
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError(
      'BOOTSTRAP_AUTH_INVALID',
      `远端配置的${label}只支持 HTTP(S)，已拒绝启动。`
    )
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError(
      'BOOTSTRAP_AUTH_INVALID',
      `生产环境远端配置的${label}必须使用 HTTPS。`
    )
  }
  if (isPrivateOrReservedHost(parsed.hostname)) {
    throw new AppError(
      'BOOTSTRAP_AUTH_INVALID',
      `远端配置的${label}指向回环、未指定或私网目标，已拒绝启动。`
    )
  }
}

function assertPackagedAuthTarget(
  value: string,
  label: string,
  baseUrl: string
): void {
  if (!value) {
    return
  }
  let resolved: URL
  try {
    resolved = /^[a-z][a-z0-9+.-]*:/i.test(value)
      ? new URL(value)
      : new URL(value, baseUrl || 'https://placeholder.invalid')
  } catch {
    throw new AppError(
      'BOOTSTRAP_AUTH_INVALID',
      `远端配置的${label}不是有效 URL，已拒绝启动。`
    )
  }
  assertPackagedAuthUrl(resolved.href, label)
}

export interface NormalizeBootstrapOptions {
  packaged?: boolean
}

export function normalizeBootstrap(
  value: unknown,
  backendUrl: string,
  options: NormalizeBootstrapOptions = {}
): BootstrapData {
  const root = unwrapData(value)
  const appConfig = objectAt(root.app)
  const server = objectAt(root.server)
  const auth = objectAt(root.auth)
  const game = objectAt(root.game)
  const fallback = fallbackBootstrap(backendUrl)
  const rawHost = stringAt(server.host, '').trim()
  const host = normalizeServerHost(rawHost, '')
  const packaged = options.packaged === true
  assertRemoteServerHost(rawHost, host, packaged)
  const hasServer = Boolean(host)
  const port = normalizeServerPort(server.port, fallback.server.port)
  const autoConnect =
    hasServer && boolAt(server.autoConnect, fallback.server.autoConnect)
  const forceExitOnEsc =
    hasServer &&
    boolAt(server.forceExitOnEsc, fallback.server.forceExitOnEsc)
  const allowMultiplayerScreen = hasServer
    ? boolAt(
        server.allowMultiplayerScreen,
        fallback.server.allowMultiplayerScreen
      )
    : true
  const loaderVersion = stringAt(appConfig.loaderVersion, 'NeoForge 21.1.268')
  const gameVersion = stringAt(appConfig.gameVersion, fallback.server.gameVersion)
  const skinSiteUrl = normalizeUrl(stringAt(auth.skinSiteUrl, ''))
  const registrationUrl = normalizeUrl(
    stringAt(auth.registrationUrl, fallback.auth.registrationUrl)
  )
  const forgotPasswordUrl = normalizeUrl(
    stringAt(auth.forgotPasswordUrl, fallback.auth.forgotPasswordUrl)
  )
  const oauthIssuerUrl = normalizeUrl(
    stringAt(auth.oauthIssuerUrl, '').trim() || fallback.auth.oauthIssuerUrl
  )
  const rawOauthClientId = auth.oauthClientId
  const oauthClientId =
    (typeof rawOauthClientId === 'string' ? rawOauthClientId.trim() : '') ||
    (typeof rawOauthClientId === 'number' && Number.isFinite(rawOauthClientId)
      ? String(rawOauthClientId)
      : '') ||
    fallback.auth.oauthClientId
  if (packaged) {
    assertPackagedAuthUrl(
      normalizeUrl(stringAt(auth.yggdrasilBaseUrl, fallback.auth.yggdrasilBaseUrl)),
      'Yggdrasil API 地址'
    )
    if (skinSiteUrl) {
      assertPackagedAuthUrl(skinSiteUrl, '皮肤站地址')
    }
    assertPackagedAuthTarget(registrationUrl, '注册地址', skinSiteUrl)
    assertPackagedAuthTarget(forgotPasswordUrl, '找回密码地址', skinSiteUrl)
    assertPackagedAuthUrl(oauthIssuerUrl, 'OAuth 授权服务地址')
  }

  const rawAnnouncements = Array.isArray(root.announcements)
    ? root.announcements
    : Array.isArray(root.items)
      ? root.items
      : []

  const announcements: Announcement[] = rawAnnouncements
    .filter(isRecord)
    .map((item, index) => {
      const body = stringAt(item.body, stringAt(item.content, ''))
      return {
        id: stringAt(item.id, `announcement-${index}`),
        title: stringAt(item.title, '未命名公告'),
        summary: stringAt(item.summary, makeSummary(body)),
        body,
        category: stringAt(item.category, '更新'),
        publishedAt: stringAt(
          item.publishedAt,
          stringAt(item.createdAt, new Date().toISOString())
        ),
        pinned: boolAt(item.pinned),
        version: stringAt(item.version) || undefined
      }
    })

  const maintenance = objectAt(appConfig.maintenance)
  const maintenanceWarning =
    boolAt(maintenance.enabled) && stringAt(maintenance.message)
      ? `服务器维护中：${stringAt(maintenance.message)}`
      : undefined

  return {
    brand: {
      serverName:
        stringAt(appConfig.name) ||
        stringAt(server.name) ||
        fallback.brand.serverName,
      englishName: stringAt(appConfig.englishName, 'SPROUT'),
      season: stringAt(appConfig.season, fallback.brand.season),
      tagline: stringAt(appConfig.tagline, fallback.brand.tagline),
      description: stringAt(server.description, fallback.brand.description),
      siteUrl: skinSiteUrl || undefined
    },
    server: {
      host,
      port,
      displayAddress: hasServer
        ? stringAt(server.address, formatServerAddress(host, port))
        : '',
      gameVersion,
      loader: parseLoader(loaderVersion),
      loaderVersion,
      autoConnect,
      forceExitOnEsc,
      allowMultiplayerScreen
    },
    auth: {
      yggdrasilBaseUrl: normalizeUrl(
        stringAt(auth.yggdrasilBaseUrl, fallback.auth.yggdrasilBaseUrl)
      ),
      registrationUrl,
      forgotPasswordUrl,
      skinSiteUrl,
      oauthIssuerUrl,
      oauthClientId
    },
    launcher: {
      defaultVersion: stringAt(game.defaultVersion, fallback.launcher.defaultVersion),
      gameVersion,
      recommendedJavaMajor: numberAt(
        game.recommendedJavaMajor,
        fallback.launcher.recommendedJavaMajor
      ),
      minMemoryMb: numberAt(game.minMemoryMb, fallback.launcher.minMemoryMb),
      maxMemoryMb: numberAt(game.maxMemoryMb, fallback.launcher.maxMemoryMb),
      autoConnect,
      forceExitOnEsc,
      allowMultiplayerScreen
    },
    announcements:
      announcements.length > 0
        ? announcements
        : maintenanceWarning
          ? [
              {
                id: 'maintenance',
                title: '根系休整中',
                summary: maintenanceWarning,
                body: maintenanceWarning,
                category: '维护',
                publishedAt: new Date().toISOString(),
                pinned: true
              }
            ]
          : fallback.announcements,
    backendUrl,
    fetchedAt: stringAt(root.generatedAt, new Date().toISOString()),
    source: 'remote',
    warning: maintenanceWarning
  }
}

export function normalizeStatus(value: unknown, server: BootstrapData['server']): ServerStatus {
  const root = unwrapData(value)
  const players = objectAt(root.players)
  const version = objectAt(root.version)
  return {
    online: boolAt(root.online),
    host: stringAt(root.host, server.host),
    port: numberAt(root.port, server.port),
    playersOnline:
      nullableNumberAt(root.playersOnline) ?? nullableNumberAt(players.online) ?? 0,
    playersMax:
      nullableNumberAt(root.playersMax) ?? nullableNumberAt(players.max) ?? 0,
    latencyMs: nullableNumberAt(root.latencyMs),
    version: stringAt(root.versionName) || stringAt(version.name, server.gameVersion),
    motd:
      typeof root.motd === 'string'
        ? root.motd
        : stringAt(objectAt(root.motd).clean, server.displayAddress),
    favicon: typeof root.favicon === 'string' ? root.favicon : undefined,
    checkedAt: stringAt(root.checkedAt, new Date().toISOString()),
    error:
      typeof root.error === 'string' && root.error
        ? root.error
        : !boolAt(root.online)
          ? '服务器暂时没有响应'
          : undefined
  }
}

export function normalizeAuthSession(
  value: unknown,
  backendUrl: string
): AuthSession {
  const root = unwrapData(value)
  const userRaw = objectAt(root.user)
  const minecraftRaw = objectAt(root.minecraft)
  const selectedProfile = safeProfileAt(minecraftRaw.selectedProfile)
  const availableProfiles = Array.isArray(minecraftRaw.availableProfiles)
    ? minecraftRaw.availableProfiles
        .map(safeProfileAt)
        .filter((profile): profile is MinecraftProfile => profile !== null)
    : []
  const fallbackUuid = stringAt(
    userRaw.uuid,
    stringAt(minecraftRaw.uuid, '')
  ).replace(/-/g, '').toLowerCase()
  const fallbackName = stringAt(
    userRaw.username,
    stringAt(
      userRaw.name,
      stringAt(minecraftRaw.username, selectedProfile?.name ?? '')
    )
  )
  const effectiveProfile =
    selectedProfile ??
    (fallbackUuid && fallbackName
      ? { id: fallbackUuid, name: fallbackName }
      : null)
  const uuid = effectiveProfile?.id ?? ''
  const name = effectiveProfile?.name ?? ''
  const accessToken = stringAt(
    minecraftRaw.accessToken,
    stringAt(root.accessToken, '')
  )
  const clientToken = stringAt(
    minecraftRaw.clientToken,
    stringAt(root.clientToken, '')
  )
  const sessionToken = stringAt(root.sessionToken, stringAt(root.token, ''))

  if (!sessionToken || !uuid || !name || !accessToken) {
    throw new AppError(
      'AUTH_RESPONSE_INVALID',
      '认证服务返回了不完整的登录信息，请稍后重试。'
    )
  }

  const profiles =
    availableProfiles.length > 0
      ? availableProfiles.some((profile) => profile.id === effectiveProfile?.id)
        ? availableProfiles
        : [effectiveProfile!, ...availableProfiles]
      : [effectiveProfile!]

  const user: UserProfile = {
    id: stringAt(userRaw.id, uuid),
    uuid,
    name,
    displayName: stringAt(userRaw.displayName) || undefined,
    avatarUrl: stringAt(userRaw.avatarUrl) || undefined,
    skinUrl: stringAt(userRaw.skinUrl) || undefined,
    banned: boolAt(userRaw.banned)
  }

  return {
    sessionToken,
    sessionExpiresAt: stringAt(
      root.expiresAt,
      stringAt(root.sessionExpiresAt, new Date(Date.now() + 30 * 864e5).toISOString())
    ),
    user,
    minecraft: {
      accessToken,
      clientToken,
      uuid,
      username: name,
      userType: stringAt(minecraftRaw.userType, 'mojang'),
      xuid: stringAt(minecraftRaw.xuid) || undefined,
      clientId: stringAt(minecraftRaw.clientId) || undefined,
      selectedProfile: effectiveProfile!,
      availableProfiles: profiles
    },
    backendUrl
  }
}

function safeProfileAt(value: unknown): MinecraftProfile | null {
  const record = objectAt(value)
  const id = stringAt(record.id).replace(/-/g, '').toLowerCase()
  const name = stringAt(record.name).trim()
  if (!/^[0-9a-f]{32}$/.test(id) || !name) {
    return null
  }
  return { id, name }
}

function extractErrorMessage(
  payload: unknown,
  status: number
): { code: string; message: string; details?: unknown } {
  const root = isRecord(payload) ? payload : {}
  const error = objectAt(root.error)
  const code =
    stringAt(error.code) ||
    stringAt(root.code) ||
    `HTTP_${status}`
  let message =
    stringAt(error.message) ||
    stringAt(root.message) ||
    stringAt(root.error) ||
    ''
  const details =
    error.details !== undefined
      ? error.details
      : root.details !== undefined
        ? root.details
        : undefined

  if (!message) {
    if (status === 401) message = '账号或密码错误，或登录状态已失效。'
    else if (status === 403) message = '当前账号无法进入服务器。'
    else if (status === 429) message = '请求过于频繁，请稍后再试。'
    else if (status >= 500) message = '认证服务暂时不可用，请稍后再试。'
    else message = `请求失败（HTTP ${status}）。`
  }

  return { code, message, details }
}

async function requestJson(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000
): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        'X-Chuya-Launcher': app.getVersion(),
        ...init.headers
      },
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    const reason =
      error instanceof Error && error.name === 'TimeoutError'
        ? '连接超时'
        : error instanceof Error
          ? error.message
          : String(error)
    throw new AppError(
      'BACKEND_UNREACHABLE',
      '无法连接初芽认证中心，请检查网络或后端服务。',
      reason
    )
  }

  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = { message: text.slice(0, 500) }
    }
  }

  if (!response.ok) {
    const parsed = extractErrorMessage(payload, response.status)
    const code =
      response.status === 401
        ? parsed.code || 'AUTH_INVALID'
        : response.status === 403
          ? parsed.code || 'ACCOUNT_FORBIDDEN'
          : parsed.code
    throw new AppError(code, parsed.message, parsed.details)
  }

  if (isRecord(payload) && payload.ok === false) {
    const parsed = extractErrorMessage(payload, response.status)
    throw new AppError(parsed.code, parsed.message, parsed.details)
  }

  return payload
}

export class HttpBackend implements BackendProvider {
  readonly demo = false

  constructor(readonly baseUrl: string) {}

  private api(pathname: string): string {
    return `${this.baseUrl}${pathname}`
  }

  async bootstrap(): Promise<BootstrapData> {
    try {
      const payload = await requestJson(this.api('/api/v1/public/bootstrap'), {
        method: 'GET'
      })
      return normalizeBootstrap(payload, this.baseUrl, {
        packaged: app.isPackaged
      })
    } catch (error) {
      await logLine('backend', `Bootstrap failed: ${String(error)}`)
      const message =
        error instanceof AppError
          ? error.message
          : '读取远端配置失败。'
      return fallbackBootstrap(this.baseUrl, message)
    }
  }

  async status(): Promise<ServerStatus> {
    const bootstrap = await this.bootstrap()
    try {
      const payload = await requestJson(this.api('/api/v1/public/status'), {
        method: 'GET'
      })
      return normalizeStatus(payload, bootstrap.server)
    } catch (error) {
      return {
        online: false,
        host: bootstrap.server.host,
        port: bootstrap.server.port,
        playersOnline: 0,
        playersMax: 0,
        latencyMs: null,
        version: bootstrap.server.gameVersion,
        motd: bootstrap.server.displayAddress,
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : '无法查询服务器状态'
      }
    }
  }

  async login(input: LoginInput): Promise<AuthSession> {
    const payload = await requestJson(this.api('/api/v1/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: input.username,
        password: input.password,
        clientToken: randomUUID().replace(/-/g, ''),
        launcherVersion: app.getVersion(),
        ...(input.profileId ? { profileId: input.profileId } : {}),
        ...(input.profileName ? { profileName: input.profileName } : {})
      })
    })
    return normalizeAuthSession(payload, this.baseUrl)
  }

  async oauthLogin(input: OAuthLoginInput): Promise<AuthSession> {
    const payload = await requestJson(this.api('/api/v1/auth/oauth-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: input.accessToken,
        refreshToken: input.refreshToken,
        launcherVersion: input.launcherVersion ?? app.getVersion()
      })
    })
    return normalizeAuthSession(payload, this.baseUrl)
  }

  async refresh(session: AuthSession): Promise<AuthSession> {
    const payload = await requestJson(this.api('/api/v1/auth/refresh'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.sessionToken}`
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        launcherVersion: app.getVersion()
      })
    })
    return normalizeAuthSession(payload, this.baseUrl)
  }

  async logout(session: AuthSession): Promise<void> {
    try {
      await requestJson(
        this.api('/api/v1/auth/logout'),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.sessionToken}`
          },
          body: JSON.stringify({ sessionToken: session.sessionToken })
        },
        6_000
      )
    } catch (error) {
      await logLine('backend', `Logout request failed: ${String(error)}`)
    }
  }
}

const DEMO_SESSION_BASE: Omit<AuthSession, 'user' | 'minecraft'> = {
  sessionToken: 'demo-session-token-chuya-launcher',
  sessionExpiresAt: new Date(Date.now() + 30 * 864e5).toISOString(),
  backendUrl: 'demo://chuya'
}

const DEMO_UUID = '5e1a0f4c8b6d4bb6a3d72bc61b3f09d2'
const DEMO_PROFILE_NAME = 'Aster'

export class DemoBackend implements BackendProvider {
  readonly demo = true
  readonly baseUrl = 'demo://chuya'

  async bootstrap(): Promise<BootstrapData> {
    const bootstrap = fallbackBootstrap(this.baseUrl)
    return {
      ...bootstrap,
      brand: {
        serverName: '初芽',
        englishName: 'SPROUT',
        season: 'SEASON 01 · 机械与藤蔓',
        tagline: '让旧世界的根，穿过钢铁重新生长。',
        description:
          '机械遗迹在森林深处苏醒，孢子沿着废弃管线扩散。与同伴建立聚落，驯服失控科技，在初芽的世界里留下属于你的生长轨迹。',
        siteUrl: CHUYA_SKIN_SITE_URL
      },
      server: {
        host: CHUYA_SERVER_HOST,
        port: CHUYA_SERVER_PORT,
        displayAddress: CHUYA_SERVER_HOST,
        gameVersion: '1.21.1',
        loader: 'NeoForge',
        loaderVersion: '21.1.268',
        autoConnect: true,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      },
      auth: {
        yggdrasilBaseUrl: CHUYA_YGGDRASIL_URL,
        registrationUrl: CHUYA_REGISTRATION_URL,
        forgotPasswordUrl: CHUYA_FORGOT_PASSWORD_URL,
        skinSiteUrl: CHUYA_SKIN_SITE_URL,
        oauthIssuerUrl: CHUYA_OAUTH_ISSUER_URL,
        oauthClientId: CHUYA_OAUTH_CLIENT_ID
      },
      launcher: {
        defaultVersion: 'Clark',
        gameVersion: '1.21.1',
        recommendedJavaMajor: 21,
        minMemoryMb: 2048,
        maxMemoryMb: 16384,
        autoConnect: true,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      },
      announcements: [
        {
          id: 'demo-1',
          title: '「根系回响」版本更新',
          summary: '机械动力与新生魔艺的配方体系完成整合，新的遗迹群落在东方森林出现。',
          body:
            '本次更新围绕机械动力与新生魔艺展开：\n\n· 重新整理 180 余项跨模组配方\n· 新增东方森林「回声遗迹」探索区域\n· 修复服务器在大量区块加载时的瞬时卡顿\n· 优化任务线第二幕的引导文本\n\n请更新整合包后，由初芽启动器直接进入服务器。',
          category: '版本',
          publishedAt: '2026-11-28T10:30:00.000Z',
          pinned: true,
          version: '1.4.0'
        },
        {
          id: 'demo-2',
          title: '周末群落共建活动',
          summary: '本周六 20:00，在主城西侧共同搭建第一座公共温室。',
          body:
            '本周六 20:00，我们将在主城西侧共同搭建第一座公共温室。\n\n无需准备材料，现场会提供基础建材与食物。建议提前完成客户端更新，并通过语音频道集合。',
          category: '活动',
          publishedAt: '2026-11-26T12:00:00.000Z',
          pinned: false
        },
        {
          id: 'demo-3',
          title: '账号安全提醒',
          summary: '初芽仅使用皮肤站外置登录，启动器不会保存你的密码。',
          body:
            '初芽使用皮肤站外置登录。启动器不会保存明文密码，登录凭证由系统安全存储加密。\n\n请勿向任何人透露皮肤站密码，也不要使用来源不明的启动器。',
          category: '系统',
          publishedAt: '2026-11-20T08:15:00.000Z',
          pinned: false
        }
      ],
      backendUrl: this.baseUrl,
      fetchedAt: new Date().toISOString(),
      source: 'remote'
    }
  }

  async status(): Promise<ServerStatus> {
    return {
      online: true,
      host: CHUYA_SERVER_HOST,
      port: CHUYA_SERVER_PORT,
      playersOnline: 86,
      playersMax: 200,
      latencyMs: 32,
      version: 'NeoForge 1.21.1',
      motd: '初芽 · 机械与藤蔓正在生长',
      checkedAt: new Date().toISOString()
    }
  }

  async login(input: LoginInput): Promise<AuthSession> {
    if (!input.username.trim() || !input.password) {
      throw new AppError('DEMO_LOGIN_REQUIRED', '请输入账号和密码。')
    }
    const username = input.username.trim().slice(0, 16)
    const uuid = DEMO_UUID
    return {
      ...DEMO_SESSION_BASE,
      user: {
        id: 'demo-user',
        uuid,
        name: username,
        displayName: username
      },
      minecraft: {
        accessToken: 'demo-access-token',
        clientToken: 'demo-client-token',
        uuid,
        username,
        userType: 'mojang',
        selectedProfile: { id: uuid, name: username },
        availableProfiles: [{ id: uuid, name: username }]
      }
    }
  }

  async oauthLogin(): Promise<AuthSession> {
    const uuid = DEMO_UUID
    const username = DEMO_PROFILE_NAME
    return {
      ...DEMO_SESSION_BASE,
      user: {
        id: 'demo-user',
        uuid,
        name: username,
        displayName: username
      },
      minecraft: {
        accessToken: 'demo-oauth-access-token',
        clientToken: 'demo-oauth-client-token',
        uuid,
        username,
        userType: 'mojang',
        selectedProfile: { id: uuid, name: username },
        availableProfiles: [{ id: uuid, name: username }]
      }
    }
  }

  async refresh(session: AuthSession): Promise<AuthSession> {
    return {
      ...session,
      sessionExpiresAt: new Date(Date.now() + 30 * 864e5).toISOString()
    }
  }

  async logout(): Promise<void> {
    // No remote state exists in demo mode.
  }
}

export function createBackend(baseUrl: string, demo: boolean): BackendProvider {
  return demo ? new DemoBackend() : new HttpBackend(baseUrl)
}
