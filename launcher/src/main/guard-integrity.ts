import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { AppError } from './errors'

const GUARD_FAILURE_MESSAGE =
  '初芽进服守卫校验失败，已拒绝启动。请重启启动器修复游戏文件。'
const SHA256_PATTERN = /^[A-Fa-f0-9]{64}$/
const GUARD_FILE_PATTERN = /^chuyaguard-[^/\\]+\.jar$/i

interface GuardPayload {
  guardJar: string
  guardSha256: string
}

function guardFailure(details: string): AppError {
  return new AppError('GUARD_INTEGRITY_FAILED', GUARD_FAILURE_MESSAGE, details)
}

function parseGuardPath(value: unknown): string[] {
  if (typeof value !== 'string') {
    throw guardFailure('payload.json 缺少有效的 guardJar 字段。')
  }
  const segments = value.split('/')
  if (
    segments.length !== 4 ||
    segments[0] !== 'versions' ||
    segments[2] !== 'mods' ||
    !segments[3] ||
    !GUARD_FILE_PATTERN.test(segments[3])
  ) {
    throw guardFailure(`guardJar 路径不符合 versions/<id>/mods/chuyaguard-*.jar：${value}`)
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
    throw guardFailure(`guardJar 包含不安全的路径片段：${value}`)
  }
  return segments
}

async function readGuardPayload(resourceRoot: string): Promise<{
  guardJar: string
  guardSha256: string
  segments: string[]
}> {
  const markerPath = path.join(resourceRoot, 'game', 'payload.json')
  let raw: string
  try {
    raw = await readFile(markerPath, 'utf8')
  } catch {
    throw guardFailure(`无法读取 payload.json：${markerPath}`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw guardFailure(`payload.json 不是有效的 JSON：${markerPath}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw guardFailure(`payload.json 结构无效：${markerPath}`)
  }

  const payload = parsed as Partial<GuardPayload>
  const segments = parseGuardPath(payload.guardJar)
  if (
    typeof payload.guardSha256 !== 'string' ||
    !SHA256_PATTERN.test(payload.guardSha256)
  ) {
    throw guardFailure('payload.json 缺少有效的 guardSha256 字段。')
  }

  return {
    guardJar: payload.guardJar as string,
    guardSha256: payload.guardSha256,
    segments
  }
}

function comparablePath(target: string): string {
  const resolved = path.resolve(target)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

async function collectGuardJars(gameRoot: string): Promise<string[]> {
  const versionsRoot = path.join(gameRoot, 'versions')
  let versions
  try {
    versions = await readdir(versionsRoot, { withFileTypes: true })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return []
    }
    throw guardFailure(`无法扫描游戏版本目录：${versionsRoot}`)
  }

  const guards: string[] = []
  for (const version of versions) {
    if (!version.isDirectory()) {
      continue
    }
    const modsRoot = path.join(versionsRoot, version.name, 'mods')
    let mods
    try {
      mods = await readdir(modsRoot, { withFileTypes: true })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        continue
      }
      throw guardFailure(`无法扫描模组目录：${modsRoot}`)
    }
    for (const mod of mods) {
      if (
        (mod.isFile() || mod.isSymbolicLink()) &&
        GUARD_FILE_PATTERN.test(mod.name)
      ) {
        guards.push(path.resolve(modsRoot, mod.name))
      }
    }
  }
  return guards
}

async function hashFile(target: string): Promise<string> {
  const hash = createHash('sha256')
  try {
    for await (const chunk of createReadStream(target)) {
      hash.update(chunk)
    }
    return hash.digest('hex')
  } catch {
    throw guardFailure(`无法读取进服守卫：${target}`)
  }
}

export async function verifyCompanionGuard(
  gameRoot: string,
  resourceRoot: string,
  versionId: string
): Promise<void> {
  const { guardJar, guardSha256, segments } = await readGuardPayload(resourceRoot)
  const expectedVersionFolder = segments[1]
  if (versionId !== expectedVersionFolder) {
    throw new AppError(
      'GUARD_INTEGRITY_FAILED',
      `所选版本不包含初芽进服守卫，仅初芽服务器实例 ${expectedVersionFolder} 可启动`
    )
  }
  const expected = path.resolve(gameRoot, ...segments)
  const copies = await collectGuardJars(gameRoot)

  if (
    copies.length !== 1 ||
    comparablePath(copies[0] ?? '') !== comparablePath(expected)
  ) {
    throw guardFailure(
      `进服守卫必须且只能存在一份：expected=${expected}, found=${copies.length}, discovery=${copies.join('; ')}`
    )
  }

  const actual = await hashFile(expected)
  if (actual.toLowerCase() !== guardSha256.toLowerCase()) {
    throw guardFailure(
      `进服守卫哈希不匹配：${guardJar} expected=${guardSha256} actual=${actual}`
    )
  }
}
