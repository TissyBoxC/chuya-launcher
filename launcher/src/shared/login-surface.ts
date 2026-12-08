import { classifyHost } from './host-policy'

interface LoginServerView {
  host?: string
  displayAddress?: string
  gameVersion?: string
  loaderVersion?: string
}

interface LoginBootstrap {
  source?: string
  server?: LoginServerView
}

export interface LoginSurface {
  serverAddress: string
  telemetrySub: string
  showStatus: boolean
  backendLabel: string
  source: 'remote' | 'fallback' | 'empty'
}

function isLoopbackHost(host: string | undefined): boolean {
  return classifyHost(host) !== 'other'
}

function extractAddressHost(address: string): string {
  const trimmed = address.trim()
  if (!trimmed) {
    return ''
  }
  // A bare loopback/unspecified address is itself the host.
  if (classifyHost(trimmed) !== 'other') {
    return trimmed
  }
  if (trimmed.startsWith('[')) {
    const closing = trimmed.indexOf(']')
    return closing > 0 ? trimmed.slice(1, closing) : trimmed
  }
  const colonCount = (trimmed.match(/:/g) ?? []).length
  if (colonCount === 1) {
    const separator = trimmed.lastIndexOf(':')
    const port = trimmed.slice(separator + 1)
    return /^\d{1,5}$/.test(port) ? trimmed.slice(0, separator) : trimmed
  }
  if (colonCount > 1) {
    // Unbracketed IPv6 with an appended port, e.g. ":::25565" or "::1:25565".
    const separator = trimmed.lastIndexOf(':')
    const port = trimmed.slice(separator + 1)
    if (/^\d{1,5}$/.test(port)) {
      const candidate = trimmed.slice(0, separator)
      if (candidate.includes(':')) {
        return candidate
      }
    }
  }
  return trimmed
}

function isLoopbackAddress(address: string | undefined): boolean {
  return Boolean(address && classifyHost(extractAddressHost(address)) !== 'other')
}

export function getLoginSurface(
  bootstrap: LoginBootstrap | null | undefined,
  backendUrl: string | null | undefined
): LoginSurface {
  const source = bootstrap?.source === 'remote' ? 'remote' : bootstrap ? 'fallback' : 'empty'
  const server = bootstrap?.server
  const rawAddress = server?.displayAddress?.trim() || ''
  const safeRemoteAddress =
    source === 'remote' &&
    rawAddress &&
    !isLoopbackHost(server?.host) &&
    !isLoopbackAddress(rawAddress)
      ? rawAddress
      : ''

  return {
    source,
    serverAddress:
      source === 'remote'
        ? safeRemoteAddress || '未配置服务器'
        : '认证中心未连接',
    telemetrySub:
      source === 'remote'
        ? `${server?.gameVersion || '1.21.1'} · ${server?.loaderVersion || 'NeoForge 21.1.268'}`
        : '服务器信息将在认证后同步',
    showStatus: source === 'remote' && Boolean(safeRemoteAddress),
    backendLabel: formatBackendLabel(backendUrl)
  }
}

export function formatBackendLabel(backendUrl: string | null | undefined): string {
  const raw = backendUrl?.trim()
  if (!raw) {
    return '未配置'
  }
  try {
    const url = new URL(raw)
    return classifyHost(url.hostname) !== 'other' ? '本地开发模式' : raw
  } catch {
    return '未配置'
  }
}
