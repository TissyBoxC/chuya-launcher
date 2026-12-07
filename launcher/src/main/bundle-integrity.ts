import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { LaunchPlanSummary } from '../shared/types'
import { AppError } from './errors'

const MARKER_VERSION = 3
const SHA256_PATTERN = /^[a-fA-F0-9]{64}$/
const GUARD_FILE_PATTERN = /^chuyaguard-[^/\\]+\.jar$/i
const REQUIRED_BUNDLE_FILES = [
  'versions/Clark/Clark.json',
  'versions/Clark/Clark.jar'
] as const
const NEOFORGE_MAIN_CLASS = 'cpw.mods.bootstraplauncher.BootstrapLauncher'

export const SERVER_BUNDLE_INTEGRITY_FAILED = 'SERVER_BUNDLE_INTEGRITY_FAILED'
const BUNDLE_FAILURE_MESSAGE =
  '服务器游戏包完整性校验失败，已拒绝启动。请重启启动器修复游戏文件。'

export interface BundleMarkerFile {
  path: string
  size: number
  sha256: string
}

export interface ServerBundlePayload {
  guardJar: string
  guardSha256: string
  clarkMods: number
}

export interface VerifiedServerBundle {
  markerPath: string
  markerVersion: number
  markerFileCount: number
  payload: ServerBundlePayload
}

interface ParsedCompletionMarker {
  version: number
  files: BundleMarkerFile[]
}

interface GuardSegments {
  segments: string[]
}

function bundleFailure(details: string): AppError {
  return new AppError(
    SERVER_BUNDLE_INTEGRITY_FAILED,
    BUNDLE_FAILURE_MESSAGE,
    details
  )
}

function isSafeRelativePath(relativePath: string): boolean {
  if (relativePath.length === 0) {
    return false
  }
  const normalized = path.posix.normalize(relativePath)
  return (
    normalized === relativePath &&
    !relativePath.startsWith('../') &&
    !path.posix.isAbsolute(relativePath) &&
    !relativePath.includes('\\') &&
    !relativePath.includes('\0')
  )
}

function parseGuardPath(value: unknown): GuardSegments {
  if (typeof value !== 'string') {
    throw bundleFailure('payload.json 缺少有效的 guardJar 字段。')
  }
  const segments = value.split('/')
  if (
    segments.length !== 4 ||
    segments[0] !== 'versions' ||
    segments[2] !== 'mods' ||
    !segments[1] ||
    !segments[3] ||
    !GUARD_FILE_PATTERN.test(segments[3])
  ) {
    throw bundleFailure(
      `guardJar 路径不符合 versions/<id>/mods/chuyaguard-*.jar：${value}`
    )
  }
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.includes('\\') ||
        segment.includes('\0') ||
        segment.includes(':')
    )
  ) {
    throw bundleFailure(`guardJar 包含不安全的路径片段：${value}`)
  }
  return { segments }
}

async function readServerBundlePayload(
  resourceRoot: string
): Promise<ServerBundlePayload & GuardSegments> {
  const payloadPath = path.join(resourceRoot, 'game', 'payload.json')
  let raw: string
  try {
    raw = await readFile(payloadPath, 'utf8')
  } catch {
    throw bundleFailure(`无法读取 payload.json：${payloadPath}`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw bundleFailure(`payload.json 不是有效的 JSON：${payloadPath}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw bundleFailure(`payload.json 结构无效：${payloadPath}`)
  }

  const payload = parsed as {
    guardJar?: unknown
    guardSha256?: unknown
    clarkMods?: unknown
  }
  const guard = parseGuardPath(payload.guardJar)
  if (
    typeof payload.guardSha256 !== 'string' ||
    !SHA256_PATTERN.test(payload.guardSha256)
  ) {
    throw bundleFailure('payload.json 缺少有效的 guardSha256 字段。')
  }
  if (
    typeof payload.clarkMods !== 'number' ||
    !Number.isSafeInteger(payload.clarkMods) ||
    payload.clarkMods <= 0
  ) {
    throw bundleFailure('payload.json 缺少有效的 clarkMods 字段。')
  }

  return {
    guardJar: payload.guardJar as string,
    guardSha256: payload.guardSha256,
    clarkMods: payload.clarkMods,
    segments: guard.segments
  }
}

function parseCompletionMarker(
  raw: string,
  markerPath: string
): ParsedCompletionMarker {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw bundleFailure(`完成标记不是有效的 JSON：${markerPath}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw bundleFailure(`完成标记结构无效：${markerPath}`)
  }

  const marker = parsed as {
    version?: unknown
    files?: unknown
    fileCount?: unknown
    totalBytes?: unknown
  }
  if (marker.version !== MARKER_VERSION) {
    throw bundleFailure(
      `完成标记版本不受支持：${String(marker.version)}，需要 ${MARKER_VERSION}。`
    )
  }
  if (!Array.isArray(marker.files) || marker.files.length === 0) {
    throw bundleFailure(`完成标记缺少非空 files 数组：${markerPath}`)
  }

  const files: BundleMarkerFile[] = []
  const seen = new Set<string>()
  for (const item of marker.files) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw bundleFailure('完成标记 files 条目结构无效。')
    }
    const entry = item as {
      path?: unknown
      size?: unknown
      sha256?: unknown
    }
    if (
      typeof entry.path !== 'string' ||
      !isSafeRelativePath(entry.path) ||
      seen.has(entry.path)
    ) {
      throw bundleFailure(
        `完成标记包含无效或重复的相对路径：${String(entry.path)}`
      )
    }
    if (
      typeof entry.size !== 'number' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0
    ) {
      throw bundleFailure(`完成标记条目大小无效：${entry.path}`)
    }
    if (
      typeof entry.sha256 !== 'string' ||
      !SHA256_PATTERN.test(entry.sha256)
    ) {
      throw bundleFailure(`完成标记条目哈希无效：${entry.path}`)
    }
    seen.add(entry.path)
    files.push({
      path: entry.path,
      size: entry.size,
      sha256: entry.sha256
    })
  }

  if (
    marker.fileCount !== undefined &&
    (typeof marker.fileCount !== 'number' ||
      !Number.isSafeInteger(marker.fileCount) ||
      marker.fileCount !== files.length)
  ) {
    throw bundleFailure('完成标记 fileCount 与 files 数量不一致。')
  }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  if (
    marker.totalBytes !== undefined &&
    (typeof marker.totalBytes !== 'number' ||
      !Number.isSafeInteger(marker.totalBytes) ||
      marker.totalBytes !== totalBytes)
  ) {
    throw bundleFailure('完成标记 totalBytes 与 files 大小总和不一致。')
  }

  return { version: MARKER_VERSION, files }
}

function resolveBundlePath(gameRoot: string, relativePath: string): string {
  const root = path.resolve(gameRoot)
  const target = path.resolve(root, ...relativePath.split('/'))
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  const comparableTarget =
    process.platform === 'win32' ? target.toLowerCase() : target
  const comparablePrefix =
    process.platform === 'win32' ? prefix.toLowerCase() : prefix
  if (!comparableTarget.startsWith(comparablePrefix)) {
    throw bundleFailure(`完成标记条目越出游戏目录：${relativePath}`)
  }
  return target
}

async function actualFileSize(target: string): Promise<number> {
  let info
  try {
    info = await stat(target)
  } catch {
    throw bundleFailure(`服务器游戏文件缺失或不可读：${target}`)
  }
  if (!info.isFile()) {
    throw bundleFailure(`服务器游戏文件不是普通文件：${target}`)
  }
  return info.size
}

async function hashFile(target: string): Promise<string> {
  try {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(target)) {
      hash.update(chunk)
    }
    return hash.digest('hex')
  } catch {
    throw bundleFailure(`无法读取服务器游戏文件：${target}`)
  }
}

/**
 * Verifies the installed payload marker and the critical Clark files before
 * any Java process is spawned. This closes post-init tampering with Clark.json,
 * Clark.jar, or the guard JAR, and rejects fake roots without a valid marker.
 */
export async function verifyServerBundle(
  gameRoot: string,
  resourceRoot: string
): Promise<VerifiedServerBundle> {
  const root = path.resolve(gameRoot)
  const markerPath = path.join(path.dirname(root), '.payload-complete.json')
  const payload = await readServerBundlePayload(resourceRoot)

  let raw: string
  try {
    raw = await readFile(markerPath, 'utf8')
  } catch {
    throw bundleFailure(`完成标记缺失或不可读：${markerPath}`)
  }
  const marker = parseCompletionMarker(raw, markerPath)
  const byPath = new Map(
    marker.files.map((file) => [file.path, file] as const)
  )

  const requiredEntries = [...REQUIRED_BUNDLE_FILES, payload.guardJar]
  for (const relativePath of requiredEntries) {
    const entry = byPath.get(relativePath)
    if (!entry) {
      throw bundleFailure(`完成标记缺少必需文件条目：${relativePath}`)
    }
    const target = resolveBundlePath(root, relativePath)
    const size = await actualFileSize(target)
    if (size !== entry.size) {
      throw bundleFailure(
        `文件大小不匹配：${relativePath} expected=${entry.size} actual=${size}`
      )
    }
    const actualHash = await hashFile(target)
    if (actualHash.toLowerCase() !== entry.sha256.toLowerCase()) {
      throw bundleFailure(
        `文件哈希不匹配：${relativePath} expected=${entry.sha256} actual=${actualHash}`
      )
    }
  }

  const guardEntry = byPath.get(payload.guardJar)
  if (
    !guardEntry ||
    guardEntry.sha256.toLowerCase() !== payload.guardSha256.toLowerCase()
  ) {
    throw bundleFailure(
      `payload.json guardSha256 与完成标记不一致：${payload.guardJar}`
    )
  }

  return {
    markerPath,
    markerVersion: marker.version,
    markerFileCount: marker.files.length,
    payload: {
      guardJar: payload.guardJar,
      guardSha256: payload.guardSha256,
      clarkMods: payload.clarkMods
    }
  }
}

/**
 * The only launch plan allowed in packaged mode is the NeoForge server pack
 * with the expected bootstrap main class and the full Clark mod count.
 */
export function verifyServerLaunchPlan(
  summary: Pick<LaunchPlanSummary, 'loader' | 'mainClass' | 'modCount'>,
  expectedModCount: number
): void {
  const loader = String(summary.loader ?? '').toLowerCase()
  const mainClass = String(summary.mainClass ?? '')
  const modCount = Number(summary.modCount)
  if (
    !loader.includes('neoforge') ||
    mainClass !== NEOFORGE_MAIN_CLASS ||
    modCount !== expectedModCount
  ) {
    throw new AppError(
      SERVER_BUNDLE_INTEGRITY_FAILED,
      BUNDLE_FAILURE_MESSAGE,
      `启动计划不是初芽 NeoForge 服务器包：loader=${String(
        summary.loader
      )} mainClass=${mainClass} modCount=${String(
        summary.modCount
      )} expectedModCount=${expectedModCount}`
    )
  }
}
