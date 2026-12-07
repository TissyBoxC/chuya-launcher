export const AUTHLIB_DRAG_PREFIX = 'authlib-injector:yggdrasil-server:'
export const AUTHLIB_YGGDRASIL_PATH = '/api/yggdrasil'

export class AuthlibDragError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'AuthlibDragError'
    this.code = code
  }
}

export interface YggdrasilImportPolicy {
  yggdrasilBaseUrl: string
  skinSiteUrl?: string
}

export interface YggdrasilImportResult {
  yggdrasilBaseUrl: string
  alreadyConfigured: boolean
}

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '')
}

function parseAbsoluteUrl(value: string, label: string): URL {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new AuthlibDragError(
      'AUTHLIB_URL_INVALID',
      `${label}不是有效的完整 URL。`
    )
  }
  return parsed
}

export function normalizeYggdrasilServerUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) {
    throw new AuthlibDragError('AUTHLIB_URL_EMPTY', '拖入内容没有包含 Yggdrasil 地址。')
  }

  const parsed = parseAbsoluteUrl(trimmed, 'Yggdrasil 地址')
  if (parsed.protocol !== 'https:') {
    throw new AuthlibDragError(
      'AUTHLIB_URL_INSECURE',
      '外置登录地址必须使用 HTTPS，已拒绝。'
    )
  }
  if (parsed.username || parsed.password) {
    throw new AuthlibDragError(
      'AUTHLIB_URL_CREDENTIALS',
      '外置登录地址不能包含账号或密码，已拒绝。'
    )
  }
  if (parsed.search || parsed.hash) {
    throw new AuthlibDragError(
      'AUTHLIB_URL_DECORATED',
      '外置登录地址不能包含查询参数或锚点，已拒绝。'
    )
  }
  if (!parsed.hostname) {
    throw new AuthlibDragError('AUTHLIB_URL_INVALID', '外置登录地址缺少主机名。')
  }

  const pathname = stripTrailingSlashes(parsed.pathname) || '/'
  return `${parsed.origin}${pathname === '/' ? '' : pathname}`
}

export function parseAuthlibDragPayload(payload: string): string {
  const trimmed = payload.replace(/^\uFEFF/, '').trim()
  if (!trimmed) {
    throw new AuthlibDragError('AUTHLIB_PAYLOAD_EMPTY', '拖入内容为空。')
  }
  if (!trimmed.toLowerCase().startsWith(AUTHLIB_DRAG_PREFIX)) {
    throw new AuthlibDragError(
      'AUTHLIB_PAYLOAD_UNSUPPORTED',
      '这不是 Blessing Skin 的外置登录按钮内容。请从皮肤站用户中心拖动“外置登录”按钮到启动器。'
    )
  }

  const encoded = trimmed.slice(AUTHLIB_DRAG_PREFIX.length).trim()
  if (!encoded) {
    throw new AuthlibDragError('AUTHLIB_PAYLOAD_EMPTY', '外置登录按钮没有包含地址。')
  }

  let decoded = encoded
  try {
    decoded = decodeURIComponent(encoded)
  } catch {
    // The button normally URL-encodes the address. If it is already a raw
    // URL, URL() below will validate it without a second decode step.
  }

  return normalizeYggdrasilServerUrl(decoded)
}

function sameOrigin(left: URL, right: URL): boolean {
  return (
    left.protocol === right.protocol &&
    left.hostname.toLowerCase() === right.hostname.toLowerCase() &&
    left.port === right.port
  )
}

export function validateYggdrasilImport(
  importedUrl: string,
  policy: YggdrasilImportPolicy
): YggdrasilImportResult {
  const normalized = normalizeYggdrasilServerUrl(importedUrl)
  const configured = policy.yggdrasilBaseUrl?.trim()
  if (!configured) {
    throw new AuthlibDragError(
      'AUTHLIB_CONFIG_MISSING',
      '管理员尚未配置初芽外置登录地址，暂时无法启用。'
    )
  }

  const normalizedConfigured = normalizeYggdrasilServerUrl(configured)
  if (normalized === normalizedConfigured) {
    return { yggdrasilBaseUrl: normalized, alreadyConfigured: true }
  }

  const imported = parseAbsoluteUrl(normalized, '拖入的 Yggdrasil 地址')
  const skinSite = policy.skinSiteUrl?.trim()
  if (skinSite) {
    const skin = parseAbsoluteUrl(skinSite, '皮肤站地址')
    if (
      sameOrigin(imported, skin) &&
      (stripTrailingSlashes(imported.pathname) || '/') === AUTHLIB_YGGDRASIL_PATH
    ) {
      return { yggdrasilBaseUrl: normalized, alreadyConfigured: false }
    }
  }

  throw new AuthlibDragError(
    'AUTHLIB_SERVER_MISMATCH',
    '拖入的外置登录地址与初芽认证中心配置不一致，已拒绝。请从初芽皮肤站用户中心拖动对应按钮。'
  )
}
