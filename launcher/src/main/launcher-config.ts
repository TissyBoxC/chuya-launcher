import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { AppError } from './errors'
import { isLoopbackOrUnspecifiedHost } from '../shared/host-policy'
import { CHUYA_BACKEND_URL } from '../shared/endpoints'

export const LAUNCHER_CONFIG_RELATIVE_PATH = path.join('config', 'launcher.json')
export const DEV_DEFAULT_BACKEND_URL = CHUYA_BACKEND_URL

export interface LauncherConfig {
  backendUrl: string
  environment: 'development' | 'production'
  source: 'development-default' | 'development-env' | 'packaged-file'
  configPath: string
}

interface LoadLauncherConfigOptions {
  isPackaged: boolean
  resourceRoot: string
  env?: NodeJS.ProcessEnv
}

export function parseBackendUrl(
  value: unknown,
  options: { production?: boolean; source?: string } = {}
): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '认证中心地址缺失，安装包内置配置无效。',
      options.source
    )
  }

  const normalized = value.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '认证中心地址格式无效，安装包内置配置必须是完整的 HTTP(S) 地址。',
      options.source
    )
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '认证中心地址必须使用 http:// 或 https://。',
      options.source
    )
  }
  if (options.production && parsed.protocol !== 'https:') {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '生产环境认证中心必须使用 https://。',
      options.source
    )
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '认证中心地址不能包含账号、密码、查询参数或锚点。',
      options.source
    )
  }
  if (options.production && isLoopbackOrUnspecifiedHost(parsed.hostname)) {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '生产环境认证中心不能指向 localhost、回环地址或未指定地址。',
      options.source
    )
  }

  return normalized
}

export async function loadLauncherConfig(
  options: LoadLauncherConfigOptions
): Promise<LauncherConfig> {
  const configPath = path.join(
    path.resolve(options.resourceRoot),
    LAUNCHER_CONFIG_RELATIVE_PATH
  )
  const env = options.env ?? process.env

  if (!options.isPackaged) {
    const configured = env.CHUYA_BACKEND_URL?.trim()
    return {
      backendUrl: parseBackendUrl(
        configured || DEV_DEFAULT_BACKEND_URL,
        { source: configPath }
      ),
      environment: 'development',
      source: configured ? 'development-env' : 'development-default',
      configPath
    }
  }

  let raw: string
  try {
    raw = await readFile(configPath, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    throw new AppError(
      'LAUNCHER_CONFIG_MISSING',
      '安装包缺少只读认证中心配置，拒绝使用本地回退地址。请重新安装完整发行包。',
      `${configPath}${code ? ` (${code})` : ''}`
    )
  }

  let parsed: unknown
  try {
    // Windows PowerShell 5.1 writes UTF-8 with a BOM for Set-Content
    // -Encoding UTF8. Node's JSON.parse rejects the BOM even though the
    // remainder is valid JSON, so tolerate it for packaged configurations.
    const jsonText = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
    parsed = JSON.parse(jsonText)
  } catch {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '安装包内置认证中心配置不是有效 JSON。',
      configPath
    )
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '安装包内置认证中心配置结构无效。',
      configPath
    )
  }

  const config = parsed as Record<string, unknown>
  if (config.environment !== 'production') {
    throw new AppError(
      'LAUNCHER_CONFIG_INVALID',
      '安装包认证中心配置必须声明 environment="production"。',
      configPath
    )
  }

  return {
    backendUrl: parseBackendUrl(config.backendUrl, {
      production: true,
      source: configPath
    }),
    environment: 'production',
    source: 'packaged-file',
    configPath
  }
}
