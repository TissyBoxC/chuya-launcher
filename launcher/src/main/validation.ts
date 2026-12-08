import { isIP } from 'node:net'
import path from 'node:path'
import { domainToASCII } from 'node:url'
import { AppError } from './errors'

const MIN_MEMORY_MB = 1024
const MAX_MEMORY_MB = 131_072
const MAX_VERSION_ID_LENGTH = 128
const INVALID_VERSION_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i

export function isValidPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65_535
}

export function normalizeServerPort(value: unknown, fallback = 25_565): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN
  if (!Number.isFinite(parsed)) {
    return fallback
  }
  const port = Math.trunc(parsed)
  return isValidPort(port) ? port : fallback
}

export function normalizeServerHost(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') {
    return fallback
  }
  const host = value.trim().replace(/\.$/, '')
  if (!host || host.length > 253) {
    return fallback
  }

  const unbracketed =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (isIP(unbracketed) === 4 || isIP(unbracketed) === 6) {
    return unbracketed
  }
  if (isIP(unbracketed) !== 0) {
    return fallback
  }
  if (host.includes(':') || host.includes('/') || host.includes('\\')) {
    return fallback
  }

  const ascii = domainToASCII(host)
  if (!ascii || ascii.length > 253) {
    return fallback
  }
  const labels = ascii.split('.')
  return labels.every((label) => DNS_LABEL.test(label)) ? ascii : fallback
}

export function formatServerAddress(host: string, port: number): string {
  return isIP(host) === 6
    ? port === 25_565
      ? `[${host}]`
      : `[${host}]:${port}`
    : port === 25_565
      ? host
      : `${host}:${port}`
}

export function isSafeVersionId(value: string): boolean {
  if (
    !value ||
    value.length > MAX_VERSION_ID_LENGTH ||
    value === '.' ||
    value === '..' ||
    value !== value.trim() ||
    INVALID_VERSION_CHARACTERS.test(value)
  ) {
    return false
  }
  return path.basename(value) === value
}

export function assertSafeVersionId(value: unknown): string {
  if (typeof value !== 'string' || !isSafeVersionId(value)) {
    throw new AppError(
      'VERSION_ID_INVALID',
      '版本标识无效，不能包含路径分隔符或特殊字符。'
    )
  }
  return value
}

export function sanitizeMemoryMb(
  value: unknown,
  fallback: number,
  minimum = MIN_MEMORY_MB,
  maximum = MAX_MEMORY_MB
): number {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN
  if (!Number.isFinite(numeric)) {
    return fallback
  }
  const rounded = Math.round(numeric)
  return Math.max(minimum, Math.min(maximum, rounded))
}

export function assertLaunchMemoryMb(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError(
      'MEMORY_INVALID',
      '内存分配必须是有限数字，不能为 NaN 或 Infinity。'
    )
  }
  const memoryMb = Math.round(value)
  if (memoryMb < MIN_MEMORY_MB || memoryMb > MAX_MEMORY_MB) {
    throw new AppError(
      'MEMORY_OUT_OF_RANGE',
      `内存分配必须在 ${MIN_MEMORY_MB}–${MAX_MEMORY_MB} MB 之间。`
    )
  }
  return memoryMb
}

export function assertServerEndpoint(host: unknown, port: unknown): {
  host: string
  port: number
} {
  const normalizedHost = normalizeServerHost(host)
  if (!normalizedHost) {
    throw new AppError(
      'SERVER_HOST_INVALID',
      '服务器地址无效，必须是合法域名、IPv4 或 IPv6，不能包含协议或路径。'
    )
  }
  if (typeof port !== 'number' || !isValidPort(port)) {
    throw new AppError(
      'SERVER_PORT_INVALID',
      '服务器端口必须是 1–65535 之间的整数。'
    )
  }
  return { host: normalizedHost, port }
}
