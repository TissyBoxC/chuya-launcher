import { access } from 'node:fs/promises'
import path from 'node:path'
import type {
  LaunchPlanSummary,
  MinecraftCredentials
} from '../shared/types'
import { AppError } from './errors'
import {
  collectLibraries,
  resolveVersion,
  rulesAllow,
  type ResolvedVersion,
  type VersionArgument
} from './versions'
import { extractNativeLibraries } from './native-extractor'
import {
  assertLaunchMemoryMb,
  assertSafeVersionId,
  assertServerEndpoint
} from './validation'
import { isPrivateOrReservedHost } from '../shared/host-policy'

export interface LaunchServerInfo {
  host: string
  port: number
  name: string
  autoConnect: boolean
  forceExitOnEsc: boolean
  allowMultiplayerScreen: boolean
}

export interface BuildLaunchPlanOptions {
  gameRoot: string
  versionId: string
  javaPath: string
  memoryMb: number
  auth: MinecraftCredentials
  server: LaunchServerInfo
  authlibPath: string
  yggdrasilBaseUrl: string
  nativesDir: string
  launcherName?: string
  launcherVersion?: string
  extraJvmArgs?: string[]
  packaged?: boolean
}

export interface LaunchPlan {
  javaPath: string
  args: string[]
  gameDir: string
  nativesDir: string
  logPathHint: string
  commandPreview: string
  classpath: string[]
  resolved: ResolvedVersion
  summary: LaunchPlanSummary
  warnings: string[]
}

async function canAccess(file: string): Promise<boolean> {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

function quoteArgument(argument: string): string {
  if (!argument || /[\s"&<>|]/.test(argument)) {
    return `"${argument.replace(/"/g, '\\"')}"`
  }
  return argument
}

export function redactCommand(command: string[]): string {
  const result: string[] = []
  for (let index = 0; index < command.length; index += 1) {
    const argument = command[index] ?? ''
    if (
      argument === '--accessToken' ||
      argument === '--clientId' ||
      argument === '--xuid'
    ) {
      result.push(argument)
      result.push('[REDACTED]')
      index += 1
      continue
    }
    if (/^--accessToken=/.test(argument)) {
      result.push('--accessToken=[REDACTED]')
      continue
    }
    result.push(argument)
  }
  return result.map(quoteArgument).join(' ')
}

function buildMemoryArgs(memoryMb: number): string[] {
  const initialHeap = Math.min(memoryMb, 4096)
  return [
    `-Xms${initialHeap}M`,
    `-Xmx${memoryMb}M`,
    '-XX:+UseG1GC',
    '-XX:+ParallelRefProcEnabled',
    '-XX:MaxGCPauseMillis=200',
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+DisableExplicitGC',
    '-XX:+AlwaysPreTouch',
    '-XX:G1NewSizePercent=30',
    '-XX:G1MaxNewSizePercent=40',
    '-XX:G1HeapRegionSize=8M',
    '-XX:G1ReservePercent=20',
    '-XX:G1HeapWastePercent=5',
    '-XX:G1MixedGCCountTarget=4',
    '-XX:InitiatingHeapOccupancyPercent=15',
    '-XX:G1MixedGCLiveThresholdPercent=90',
    '-XX:G1RSetUpdatingPauseTimePercent=5',
    '-XX:SurvivorRatio=32',
    '-XX:+PerfDisableSharedMem',
    '-XX:MaxTenuringThreshold=1',
    '-Dfile.encoding=UTF-8',
    '-Dstdout.encoding=UTF-8',
    '-Dstderr.encoding=UTF-8'
  ]
}

function resolveArgumentEntry(
  entry: string | VersionArgument,
  features: Record<string, boolean>
): string[] {
  if (typeof entry === 'string') {
    return [entry]
  }
  if (entry.rules && !rulesAllow(entry.rules, features)) {
    return []
  }
  return Array.isArray(entry.value) ? entry.value : [entry.value]
}

function replacePlaceholders(
  value: string,
  placeholders: Record<string, string>
): string {
  return value.replace(/\$\{([^}]+)\}/g, (whole, key: string) => {
    return Object.prototype.hasOwnProperty.call(placeholders, key)
      ? (placeholders[key] ?? '')
      : whole
  })
}

function assertNoUnknownPlaceholders(
  args: string[],
  context: string
): void {
  const unresolved = args.find((arg) => /\$\{[^}]+\}/.test(arg))
  if (unresolved) {
    throw new AppError(
      'LAUNCH_PLACEHOLDER_UNRESOLVED',
      `启动参数中有无法解析的占位符：${context}`,
      unresolved
    )
  }
}

function stripDirectConnectArgs(args: string[]): string[] {
  const result: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? ''
    if (
      argument === '--server' ||
      argument === '--port' ||
      argument.startsWith('--quickPlay')
    ) {
      const next = args[index + 1]
      if (next && !next.startsWith('--')) {
        index += 1
      }
      continue
    }
    if (argument.startsWith('--server=') || argument.startsWith('--port=')) {
      continue
    }
    result.push(argument)
  }
  return result
}

export async function buildLaunchPlan(
  options: BuildLaunchPlanOptions
): Promise<LaunchPlan> {
  const warnings: string[] = []
  const memoryMb = assertLaunchMemoryMb(options.memoryMb)
  const versionId = assertSafeVersionId(options.versionId)
  const server = assertServerEndpoint(options.server.host, options.server.port)
  const packaged = options.packaged === true
  if (!/^https?:\/\//i.test(options.yggdrasilBaseUrl)) {
    throw new AppError(
      'YGGDRASIL_MISSING',
      '尚未配置外置登录地址，请管理员在管理台填写 Yggdrasil 地址。'
    )
  }
  let yggdrasilUrl: URL
  try {
    yggdrasilUrl = new URL(options.yggdrasilBaseUrl)
  } catch {
    throw new AppError(
      'YGGDRASIL_INVALID',
      '外置登录地址不是有效 URL，已拒绝启动。'
    )
  }
  if (!['http:', 'https:'].includes(yggdrasilUrl.protocol)) {
    throw new AppError(
      'YGGDRASIL_INVALID',
      '外置登录地址只支持 HTTP(S)，已拒绝启动。'
    )
  }
  if (packaged && yggdrasilUrl.protocol !== 'https:') {
    throw new AppError(
      'YGGDRASIL_INSECURE',
      '生产环境外置登录地址必须使用 HTTPS。'
    )
  }
  if (packaged && isPrivateOrReservedHost(yggdrasilUrl.hostname)) {
    throw new AppError(
      'YGGDRASIL_UNSAFE',
      '生产环境外置登录地址不能指向回环、未指定或私网目标。'
    )
  }
  if (packaged && isPrivateOrReservedHost(server.host)) {
    throw new AppError(
      'SERVER_ENDPOINT_UNSAFE',
      '生产环境服务器地址不能指向回环、未指定或私网目标。'
    )
  }
  if (!(await canAccess(options.javaPath))) {
    throw new AppError('JAVA_NOT_FOUND', '找不到所选的 Java 程序。', options.javaPath)
  }
  if (!(await canAccess(options.authlibPath))) {
    throw new AppError(
      'AUTHLIB_NOT_FOUND',
      '启动器内置的 authlib-injector 缺失，无法进行外置登录。',
      options.authlibPath
    )
  }

  const resolved = await resolveVersion(options.gameRoot, versionId)
  if (!resolved.info.runnable) {
    throw new AppError(
      'VERSION_NOT_RUNNABLE',
      `版本 ${versionId} 无法启动：${resolved.info.problem ?? '文件不完整'}`
    )
  }

  const libraries = await collectLibraries(options.gameRoot, resolved.merged.libraries)
  const missing = libraries.filter((library) => !library.exists)
  if (missing.length > 0) {
    throw new AppError(
      'LIBRARIES_MISSING',
      `整合包缺少 ${missing.length} 个 Windows 运行库，无法启动。`,
      missing.slice(0, 8).map((library) => library.relativePath).join('\n')
    )
  }
  if (!(await canAccess(resolved.clientJarPath))) {
    throw new AppError(
      'CLIENT_JAR_MISSING',
      '找不到客户端主 JAR，请检查 .minecraft 是否完整。',
      resolved.clientJarPath
    )
  }
  if (!(await canAccess(resolved.assetIndexPath))) {
    throw new AppError(
      'ASSET_INDEX_MISSING',
      `缺少资源索引 ${resolved.merged.assetIndexId}.json，启动器不会自动下载游戏资源。`,
      resolved.assetIndexPath
    )
  }

  const classpath = [
    ...libraries
      .filter((library) => !library.native)
      .map((library) => library.fullPath),
    resolved.clientJarPath
  ]
  const nativeSources = libraries
    .filter((library) => library.native)
    .map((library) => ({
      name: library.name,
      jarPath: library.fullPath,
      extractExclude: library.extractExclude
    }))
  let nativeCount = 0
  let nativeDllCount = 0
  try {
    const extracted = await extractNativeLibraries(nativeSources, options.nativesDir)
    nativeCount = extracted.files.length
    nativeDllCount = extracted.dllFiles.length
    warnings.push(
      `原生库：${extracted.dllFiles.length} 个 DLL，${extracted.files.length} 个文件已解压到 ${options.nativesDir}`
    )
  } catch (error) {
    throw new AppError(
      'NATIVE_EXTRACTION_FAILED',
      '无法解压 Minecraft 原生运行库，游戏将无法加载 LWJGL。',
      error instanceof Error ? error.message : String(error)
    )
  }
  if (nativeSources.length > 0 && nativeDllCount === 0) {
    throw new AppError(
      'NATIVE_LIBRARIES_EMPTY',
      '原生库 JAR 中没有找到 DLL，整合包可能不完整。',
      nativeSources.map((library) => library.jarPath).join('\n')
    )
  }
  const classpathSeparator = process.platform === 'win32' ? ';' : ':'
  const classpathString = classpath.join(classpathSeparator)
  const logConfigId = resolved.merged.logging?.client?.file?.id
  const logConfigPath = logConfigId
    ? path.join(resolved.assetsDir, 'log_configs', logConfigId)
    : ''
  const hasLogConfig = logConfigPath ? await canAccess(logConfigPath) : false

  const features: Record<string, boolean> = {
    is_demo_user: false,
    has_custom_resolution: false,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false
  }
  const placeholders: Record<string, string> = {
    auth_player_name: options.auth.username,
    version_name: resolved.folderName,
    game_directory: resolved.gameDir,
    assets_root: resolved.assetsDir,
    assets_index_name: resolved.merged.assetIndexId,
    auth_uuid: options.auth.uuid.replace(/-/g, ''),
    auth_access_token: options.auth.accessToken,
    clientid: options.auth.clientId ?? '',
    auth_xuid: options.auth.xuid ?? '',
    user_type: options.auth.userType || 'mojang',
    version_type: resolved.merged.type,
    natives_directory: options.nativesDir,
    launcher_name: options.launcherName ?? 'ChuyaLauncher',
    launcher_version: options.launcherVersion ?? '0.1.0',
    classpath: classpathString,
    classpath_separator: classpathSeparator,
    library_directory: path.join(options.gameRoot, 'libraries'),
    path: hasLogConfig ? logConfigPath : ''
  }

  const jvmArgs: string[] = buildMemoryArgs(memoryMb)
  jvmArgs.push(
    `-Dchuya.serverHost=${server.host}`,
    `-Dchuya.serverPort=${server.port}`,
    `-Dchuya.serverName=${options.server.name}`,
    `-Dchuya.forceConnect=${String(options.server.autoConnect)}`,
    `-Dchuya.autoReconnect=${String(options.server.autoConnect)}`,
    `-Dchuya.exitOnPause=${String(options.server.forceExitOnEsc)}`,
    `-Dchuya.allowMultiplayerScreen=${String(options.server.allowMultiplayerScreen)}`,
    `-Dchuya.launcherVersion=${options.launcherVersion ?? '0.1.0'}`,
    `-javaagent:${options.authlibPath}=${options.yggdrasilBaseUrl.replace(/\/+$/, '')}`
  )

  const rawJvm = resolved.merged.jvmArguments
    .flatMap((entry) => resolveArgumentEntry(entry, features))
    .filter((argument) => !argument.startsWith('-Dchuya.'))
  const hasLogConfigurationArg = rawJvm.some((argument) =>
    argument.includes('log4j.configurationFile')
  )
  for (const raw of rawJvm) {
    if (!raw) {
      continue
    }
    if (raw.includes('${path}') && !hasLogConfig) {
      continue
    }
    jvmArgs.push(replacePlaceholders(raw, placeholders))
  }

  if (!jvmArgs.includes('-cp') && !jvmArgs.includes('-classpath')) {
    jvmArgs.push('-cp', classpathString)
  }
  if (!jvmArgs.some((argument) => argument.startsWith('-Djava.library.path='))) {
    jvmArgs.push(`-Djava.library.path=${options.nativesDir}`)
  }
  if (!hasLogConfigurationArg || !hasLogConfig) {
    jvmArgs.push('-Dlog4j2.formatMsgNoLookups=true')
  }

  const rawGame = resolved.merged.gameArguments.length > 0
    ? resolved.merged.gameArguments.flatMap((entry) => resolveArgumentEntry(entry, features))
    : resolved.merged.minecraftArguments
      ? resolved.merged.minecraftArguments.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []
      : []

  const gameArgs: string[] = []
  for (const raw of rawGame) {
    if (!raw) {
      continue
    }
    const replaced = replacePlaceholders(raw, placeholders)
    gameArgs.push(replaced)
  }

  if (!gameArgs.includes('--username')) {
    gameArgs.push(
      '--username',
      options.auth.username,
      '--uuid',
      options.auth.uuid.replace(/-/g, ''),
      '--accessToken',
      options.auth.accessToken,
      '--userType',
      options.auth.userType || 'mojang',
      '--version',
      resolved.folderName,
      '--gameDir',
      resolved.gameDir,
      '--assetsDir',
      resolved.assetsDir,
      '--assetIndex',
      resolved.merged.assetIndexId
    )
  }

  const sanitizedGameArgs = stripDirectConnectArgs(gameArgs)
  const directConnectAddress = server.host.includes(':')
    ? `[${server.host}]:${server.port}`
    : `${server.host}:${server.port}`
  if (options.server.autoConnect) {
    sanitizedGameArgs.push(
      '--quickPlayMultiplayer',
      directConnectAddress
    )
  }
  gameArgs.splice(0, gameArgs.length, ...sanitizedGameArgs)

  if (options.server.autoConnect && gameArgs.includes('--quickPlayMultiplayer')) {
    const quickPlayIndex = gameArgs.indexOf('--quickPlayMultiplayer')
    const endpoint = gameArgs[quickPlayIndex + 1]
    if (endpoint !== directConnectAddress) {
      throw new AppError(
        'SERVER_ENDPOINT_MISMATCH',
        '直连参数与后台配置不一致，已拒绝启动。'
      )
    }
  }

  if (options.extraJvmArgs?.length) {
    jvmArgs.push(
      ...options.extraJvmArgs.filter((argument) => !argument.startsWith('-Dchuya.'))
    )
  }

  const command = [
    options.javaPath,
    ...jvmArgs,
    resolved.merged.mainClass,
    ...gameArgs
  ]
  assertNoUnknownPlaceholders(command.slice(1), 'JVM 或游戏参数')

  const commandPreview = redactCommand(command)
  const libraryCount = libraries.length

  return {
    javaPath: options.javaPath,
    args: command.slice(1),
    gameDir: resolved.gameDir,
    nativesDir: options.nativesDir,
    logPathHint: resolved.gameDir,
    commandPreview,
    classpath,
    resolved,
    warnings,
    summary: {
      versionId: resolved.folderName,
      mcVersion: resolved.mcVersion,
      loader: resolved.loader,
      mainClass: resolved.merged.mainClass,
      gameDir: resolved.gameDir,
      javaMajor: resolved.info.javaMajor,
      libraryCount: classpath.length,
      modCount: resolved.modCount,
      commandPreview
    }
  }
}
