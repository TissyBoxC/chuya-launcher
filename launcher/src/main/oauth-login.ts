import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { AppError } from './errors'

export const YGGDRASIL_CONNECT_SCOPE =
  'openid profile offline_access Yggdrasil.PlayerProfiles.Select'

const CALLBACK_PATH = '/yggc/launcher'
const MAX_CALLBACK_URL_LENGTH = 8 * 1024
const DEFAULT_LOGIN_TIMEOUT_MS = 5 * 60 * 1000
const TOKEN_TIMEOUT_MS = 10_000
const USERINFO_TIMEOUT_MS = 10_000
const PROFILE_REQUIRED_MESSAGE =
  '该皮肤站账号还没有游戏角色。请先在皮肤站创建角色，再回来重新检测。'

const CALLBACK_SUCCESS_HTML =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>初芽启动器</title></head><body><h1>登录完成，请返回初芽启动器</h1><p>你可以关闭此页面。</p></body></html>'

export interface OAuthUserInfo {
  sub: string
  nickname?: string
  selectedProfile?: { id: string; name: string }
  availableProfiles?: Array<{ id: string; name: string }>
}

export interface OAuthLoginResult {
  accessToken: string
  refreshToken: string
  expiresIn: number
  userInfo: OAuthUserInfo
}

export interface AuthorizationUrlInput {
  issuerUrl: string
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
  scope?: string
}

export interface StartYggdrasilConnectLoginOptions {
  issuerUrl: string
  clientId: string
  skinSiteUrl: string
  openExternal: (url: string) => Promise<void> | void
  timeoutMs?: number
  onStage?: (stage: string) => void
}

interface OAuthProfile {
  id: string
  name: string
}

type CallbackMessage =
  | { kind: 'authorized'; code: string }
  | { kind: 'error'; error: string | null; description: string | null }
  | { kind: 'failed'; error: AppError }

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64url')
}

export function buildPkcePair(): { verifier: string; challenge: string } {
  const verifier = base64Url(randomBytes(48))
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

function normalizeHttpsBaseUrl(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed) {
    throw new AppError('OAUTH_NOT_CONFIGURED', `管理员尚未配置${label}。`)
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new AppError('OAUTH_CONFIG_INVALID', `${label}不是有效的 URL。`)
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('OAUTH_CONFIG_INVALID', `${label}必须使用 HTTPS。`)
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new AppError(
      'OAUTH_CONFIG_INVALID',
      `${label}不能包含账号、密码、查询参数或锚点。`
    )
  }
  const pathname = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${pathname === '/' ? '' : pathname}`
}

function assertLoopbackRedirectUri(value: string): void {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new AppError('OAUTH_CONFIG_INVALID', 'OAuth 回调地址无效。')
  }
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.pathname !== CALLBACK_PATH ||
    parsed.search ||
    parsed.hash
  ) {
    throw new AppError('OAUTH_CONFIG_INVALID', 'OAuth 回调地址必须指向本机回环地址。')
  }
}

export function buildAuthorizationUrl(input: AuthorizationUrlInput): string {
  const issuer = normalizeHttpsBaseUrl(input.issuerUrl, 'OAuth 授权服务地址')
  const clientId = input.clientId.trim()
  if (!clientId) {
    throw new AppError('OAUTH_NOT_CONFIGURED', '管理员尚未配置 OAuth 客户端。')
  }
  if (!input.state.trim()) {
    throw new AppError('OAUTH_CONFIG_INVALID', 'OAuth state 不能为空。')
  }
  if (!input.codeChallenge.trim()) {
    throw new AppError('OAUTH_CONFIG_INVALID', 'OAuth PKCE challenge 不能为空。')
  }
  assertLoopbackRedirectUri(input.redirectUri)

  const url = new URL(`${issuer}/auth`)
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', input.scope ?? YGGDRASIL_CONNECT_SCOPE)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('state', input.state)
  url.searchParams.set('code_challenge', input.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  // Blessing Skin / Janus only returns a refresh token for the
  // offline_access scope after an explicit consent prompt. The skin-site
  // consent view auto-approves this client, so this stays zero-click for
  // players while keeping long-lived launcher sessions working.
  url.searchParams.set('prompt', 'consent')
  return url.toString()
}

function truncateDescription(value: string | null): string {
  const compact = (value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return compact.length > 160 ? `${compact.slice(0, 159)}…` : compact
}

export function mapOAuthCallbackError(
  error: string | null,
  description: string | null
): AppError | null {
  const descriptionText = (description ?? '').toLowerCase()
  if (
    descriptionText.includes('no_available_profiles') ||
    descriptionText.includes('mc_profile_required')
  ) {
    return new AppError('MC_PROFILE_REQUIRED', PROFILE_REQUIRED_MESSAGE)
  }

  const errorCode = (error ?? '').trim().toLowerCase()
  if (!errorCode && !descriptionText) {
    return null
  }
  if (errorCode === 'access_denied') {
    return new AppError('AUTH_CANCELLED', '登录已取消。')
  }

  const safeDescription = truncateDescription(description)
  return new AppError(
    'OAUTH_CALLBACK_FAILED',
    safeDescription
      ? `OAuth 登录失败：${safeDescription}`
      : 'OAuth 登录失败，请重新尝试。'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringAt(value: Record<string, unknown>, key: string): string {
  const field = value[key]
  return typeof field === 'string' ? field : ''
}

function numberAt(value: Record<string, unknown>, key: string): number {
  const field = value[key]
  if (typeof field === 'number' && Number.isFinite(field)) {
    return field
  }
  if (typeof field === 'string' && field.trim()) {
    const parsed = Number(field)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  return 0
}

function parseProfile(value: unknown): OAuthProfile | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const id = stringAt(value, 'id').replace(/-/g, '').toLowerCase()
  const name = stringAt(value, 'name').trim()
  if (!/^[0-9a-f]{32}$/.test(id) || !name) {
    return undefined
  }
  return { id, name }
}

async function readJsonObject(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text()
  if (!text) {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function tokenErrorDetail(payload: Record<string, unknown>): string {
  return truncateDescription(
    stringAt(payload, 'error_description') ||
      stringAt(payload, 'error_message') ||
      stringAt(payload, 'message')
  )
}

interface TokenResult {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

async function exchangeAuthorizationCode(input: {
  issuerUrl: string
  clientId: string
  code: string
  redirectUri: string
  codeVerifier: string
}): Promise<TokenResult> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    code_verifier: input.codeVerifier
  }).toString()

  let response: Response
  try {
    response = await fetch(`${input.issuerUrl}/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS)
    })
  } catch {
    throw new AppError(
      'OAUTH_TOKEN_FAILED',
      '无法连接 OAuth 授权服务，请稍后重试。'
    )
  }

  const payload = await readJsonObject(response)
  if (!response.ok) {
    const detail = tokenErrorDetail(payload)
    throw new AppError(
      'OAUTH_TOKEN_FAILED',
      detail
        ? `OAuth 令牌交换失败：${detail}`
        : `OAuth 令牌交换失败（HTTP ${response.status}）。`
    )
  }

  const accessToken = stringAt(payload, 'access_token')
  const refreshToken = stringAt(payload, 'refresh_token')
  if (!accessToken || !refreshToken) {
    throw new AppError(
      'OAUTH_TOKEN_INVALID',
      'OAuth 授权服务没有返回完整的登录凭证，请重新登录。'
    )
  }

  const expiresIn = numberAt(payload, 'expires_in')
  return {
    accessToken,
    refreshToken,
    expiresIn: expiresIn > 0 ? expiresIn : 259_200
  }
}

async function fetchUserInfo(
  skinSiteUrl: string,
  accessToken: string
): Promise<OAuthUserInfo> {
  let response: Response
  try {
    response = await fetch(`${skinSiteUrl}/yggc/userinfo`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(USERINFO_TIMEOUT_MS)
    })
  } catch {
    throw new AppError(
      'OAUTH_USERINFO_FAILED',
      '无法读取皮肤站账号信息，请检查网络后重试。'
    )
  }

  if (!response.ok) {
    throw new AppError(
      'OAUTH_USERINFO_FAILED',
      `皮肤站账号信息读取失败（HTTP ${response.status}）。`
    )
  }

  const payload = await readJsonObject(response)
  const sub = stringAt(payload, 'sub').trim()
  if (!sub) {
    throw new AppError(
      'OAUTH_USERINFO_INVALID',
      '皮肤站返回的账号信息缺少用户标识，请重新登录。'
    )
  }

  const userInfo: OAuthUserInfo = { sub }
  const nickname = stringAt(payload, 'nickname').trim()
  if (nickname) {
    userInfo.nickname = nickname
  }
  const selectedProfile = parseProfile(payload.selectedProfile)
  if (selectedProfile) {
    userInfo.selectedProfile = selectedProfile
  }
  if (Array.isArray(payload.availableProfiles)) {
    const availableProfiles = payload.availableProfiles
      .map(parseProfile)
      .filter((profile): profile is OAuthProfile => profile !== undefined)
    if (availableProfiles.length > 0) {
      userInfo.availableProfiles = availableProfiles
    }
  }
  return userInfo
}

function listenOnLoopback(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.off('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(0, '127.0.0.1')
  })
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
  })
}

export async function startYggdrasilConnectLogin(
  options: StartYggdrasilConnectLoginOptions
): Promise<OAuthLoginResult> {
  const issuerUrl = normalizeHttpsBaseUrl(
    options.issuerUrl,
    'OAuth 授权服务地址'
  )
  const skinSiteUrl = normalizeHttpsBaseUrl(options.skinSiteUrl, '皮肤站地址')
  const clientId = options.clientId.trim()
  if (!clientId) {
    throw new AppError('OAUTH_NOT_CONFIGURED', '管理员尚未配置 OAuth 客户端。')
  }

  const { verifier, challenge } = buildPkcePair()
  const state = base64Url(randomBytes(32))
  let settleCallback: ((message: CallbackMessage) => void) | null = null
  let callbackSettled = false
  const callbackPromise = new Promise<CallbackMessage>((resolve) => {
    settleCallback = (message) => {
      if (callbackSettled) {
        return
      }
      callbackSettled = true
      resolve(message)
    }
  })

  let timeoutHandle: NodeJS.Timeout | undefined
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_LOGIN_TIMEOUT_MS
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new AppError('OAUTH_TIMEOUT', '登录授权超时，请重新尝试。'))
    }, timeoutMs)
  })

  const server = http.createServer((request, response) => {
    const rawUrl = request.url ?? ''
    if (rawUrl.length > MAX_CALLBACK_URL_LENGTH) {
      response.writeHead(414, {
        'Content-Type': 'text/plain; charset=utf-8',
        Connection: 'close'
      })
      response.end('OAuth callback URL too long')
      settleCallback?.({
        kind: 'failed',
        error: new AppError(
          'OAUTH_CALLBACK_FAILED',
          'OAuth 回调地址过长，已拒绝处理。'
        )
      })
      return
    }

    let requestUrl: URL
    try {
      requestUrl = new URL(rawUrl, 'http://127.0.0.1')
    } catch {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Bad Request')
      return
    }

    if (request.method !== 'GET' || requestUrl.pathname !== CALLBACK_PATH) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Not Found')
      return
    }

    if (requestUrl.searchParams.get('state') !== state) {
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
      response.end(
        '<!doctype html><html lang="zh-CN"><body><h1>登录校验失败，请返回初芽启动器重试。</h1></body></html>'
      )
      settleCallback?.({
        kind: 'failed',
        error: new AppError(
          'OAUTH_STATE_MISMATCH',
          'OAuth 回调校验失败，请重新登录。'
        )
      })
      return
    }

    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    })
    response.end(CALLBACK_SUCCESS_HTML)

    const error = requestUrl.searchParams.get('error')
    const description = requestUrl.searchParams.get('error_description')
    if (error) {
      settleCallback?.({ kind: 'error', error, description })
      return
    }

    const code = requestUrl.searchParams.get('code')
    if (!code) {
      settleCallback?.({
        kind: 'failed',
        error: new AppError(
          'OAUTH_CALLBACK_FAILED',
          '登录回调缺少授权码，请重新登录。'
        )
      })
      return
    }
    settleCallback?.({ kind: 'authorized', code })
  })

  try {
    await listenOnLoopback(server)
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new AppError('OAUTH_CALLBACK_FAILED', '无法启动本机登录回调服务。')
    }
    const port = (address as AddressInfo).port
    const redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`
    const authorizationUrl = buildAuthorizationUrl({
      issuerUrl,
      clientId,
      redirectUri,
      state,
      codeChallenge: challenge
    })

    options.onStage?.('opening-browser')
    const openExternalPromise = Promise.resolve().then(() =>
      options.openExternal(authorizationUrl)
    )
    try {
      await Promise.race([openExternalPromise, timeoutPromise])
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      throw new AppError(
        'OAUTH_BROWSER_FAILED',
        '无法打开系统浏览器，请检查默认浏览器设置后重试。'
      )
    }

    const callback = await Promise.race([callbackPromise, timeoutPromise])
    if (callback.kind === 'failed') {
      throw callback.error
    }
    if (callback.kind === 'error') {
      const mapped = mapOAuthCallbackError(callback.error, callback.description)
      throw (
        mapped ??
        new AppError('OAUTH_CALLBACK_FAILED', 'OAuth 登录失败，请重新尝试。')
      )
    }

    options.onStage?.('exchanging-token')
    const token = await exchangeAuthorizationCode({
      issuerUrl,
      clientId,
      code: callback.code,
      redirectUri,
      codeVerifier: verifier
    })

    options.onStage?.('fetching-userinfo')
    const userInfo = await fetchUserInfo(skinSiteUrl, token.accessToken)
    options.onStage?.('completed')

    return {
      accessToken: token.accessToken,
      refreshToken: token.refreshToken,
      expiresIn: token.expiresIn,
      userInfo
    }
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle)
    }
    await closeServer(server)
  }
}
