import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import path from 'node:path'
import type { BootstrapProgress } from '../shared/types'

const MARKER_VERSION = 3
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const PROGRESS_REPORT_INTERVAL_MS = 250
const PROTECTED_SEGMENTS = new Set([
  'saves',
  'logs',
  'crash-reports',
  'screenshots',
  'config',
  'defaultconfigs',
  'kubejs',
  'tacz',
  'resourcepacks',
  'shaderpacks'
])
const PROTECTED_FILES = new Set([
  'options.txt',
  'optionsof.txt',
  'servers.dat',
  'servers.dat_old',
  'usercache.json',
  'launcher_profiles.json',
  'launcher_accounts.json'
])

interface PayloadFile {
  absolutePath: string
  relativePath: string
  size: number
  modifiedMs: number
}

interface ManifestFile {
  path: string
  size: number
  sha256: string
}

interface HashedPayloadFile extends PayloadFile {
  sha256: string
}

interface CompletionMarker {
  version: number
  fingerprint: string
  sourceFingerprint: string
  source: string
  target: string
  completedAt: string
  fileCount: number
  totalBytes: number
  files: ManifestFile[]
}

export interface PayloadMaterializeResult {
  root: string
  repaired: boolean
  copiedFiles: number
  skippedFiles: number
  protectedFiles: number
  totalFiles: number
  totalBytes: number
  fingerprint: string
  markerPath: string
}

function normalizeRelative(relativePath: string): string {
  return relativePath.split(path.sep).join('/')
}

function isSafeRelativePath(relativePath: string): boolean {
  const normalized = path.posix.normalize(relativePath)
  return (
    normalized === relativePath &&
    !relativePath.startsWith('../') &&
    !path.posix.isAbsolute(relativePath) &&
    !relativePath.includes('\\') &&
    !relativePath.includes('\0')
  )
}

function isProtectedUserPath(relativePath: string): boolean {
  const normalized = normalizeRelative(relativePath)
  const segments = normalized.toLowerCase().split('/')
  if (segments.some((segment) => PROTECTED_SEGMENTS.has(segment))) {
    return true
  }
  return PROTECTED_FILES.has(segments[segments.length - 1] ?? '')
}

async function collectPayloadFiles(root: string): Promise<PayloadFile[]> {
  const files: PayloadFile[] = []
  const stack = [root]

  while (stack.length > 0) {
    const current = stack.pop()
    if (!current) continue
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      const absolutePath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(absolutePath)
        continue
      }
      if (!entry.isFile()) {
        continue
      }
      const info = await stat(absolutePath)
      files.push({
        absolutePath,
        relativePath: normalizeRelative(path.relative(root, absolutePath)),
        size: info.size,
        modifiedMs: info.mtimeMs
      })
    }
  }

  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
  return files
}

function payloadMetadataFingerprint(sourceRoot: string, files: PayloadFile[]): string {
  const hash = createHash('sha256')
  hash.update(`chuya-payload-metadata-v${MARKER_VERSION}\n`)
  hash.update(`${path.resolve(sourceRoot).toLowerCase()}\n`)
  for (const file of files) {
    hash.update(
      `${file.relativePath}\0${file.size}\0${Math.trunc(file.modifiedMs)}\n`
    )
  }
  return hash.digest('hex')
}

function manifestFingerprint(files: ManifestFile[]): string {
  const hash = createHash('sha256')
  hash.update(`chuya-payload-manifest-v${MARKER_VERSION}\n`)
  for (const file of files) {
    hash.update(`${file.path}\0${file.size}\0${file.sha256}\n`)
  }
  return hash.digest('hex')
}

async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function manifestMatchesFiles(
  files: PayloadFile[],
  manifest: ManifestFile[]
): boolean {
  const byPath = new Map(manifest.map((file) => [file.path, file]))
  if (byPath.size !== files.length) {
    return false
  }
  return files.every((file) => {
    const entry = byPath.get(file.relativePath)
    return Boolean(entry && entry.size === file.size && SHA256_PATTERN.test(entry.sha256))
  })
}

function validMarker(parsed: unknown): CompletionMarker | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }
  const marker = parsed as Partial<CompletionMarker>
  if (
    marker.version !== MARKER_VERSION ||
    typeof marker.fingerprint !== 'string' ||
    !SHA256_PATTERN.test(marker.fingerprint) ||
    typeof marker.sourceFingerprint !== 'string' ||
    !SHA256_PATTERN.test(marker.sourceFingerprint) ||
    typeof marker.fileCount !== 'number' ||
    typeof marker.totalBytes !== 'number' ||
    !Array.isArray(marker.files)
  ) {
    return null
  }
  const files: ManifestFile[] = []
  const seen = new Set<string>()
  for (const item of marker.files) {
    if (!item || typeof item !== 'object') return null
    const entry = item as Partial<ManifestFile>
    if (
      typeof entry.path !== 'string' ||
      !isSafeRelativePath(entry.path) ||
      typeof entry.size !== 'number' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0 ||
      typeof entry.sha256 !== 'string' ||
      !SHA256_PATTERN.test(entry.sha256) ||
      seen.has(entry.path)
    ) {
      return null
    }
    seen.add(entry.path)
    files.push({ path: entry.path, size: entry.size, sha256: entry.sha256 })
  }
  if (marker.fileCount !== files.length) {
    return null
  }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  if (marker.totalBytes !== totalBytes) {
    return null
  }
  if (manifestFingerprint(files) !== marker.fingerprint) {
    return null
  }
  return {
    version: MARKER_VERSION,
    fingerprint: marker.fingerprint,
    sourceFingerprint: marker.sourceFingerprint,
    source: typeof marker.source === 'string' ? marker.source : '',
    target: typeof marker.target === 'string' ? marker.target : '',
    completedAt: typeof marker.completedAt === 'string' ? marker.completedAt : '',
    fileCount: files.length,
    totalBytes,
    files
  }
}

async function readMarker(markerPath: string): Promise<CompletionMarker | null> {
  try {
    return validMarker(JSON.parse(await readFile(markerPath, 'utf8')))
  } catch {
    return null
  }
}

async function fileSize(target: string): Promise<number | null> {
  try {
    const info = await stat(target)
    return info.isFile() ? info.size : null
  } catch {
    return null
  }
}

async function directoryExists(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

async function writeMarkerAtomically(
  markerPath: string,
  marker: CompletionMarker
): Promise<void> {
  await mkdir(path.dirname(markerPath), { recursive: true })
  const temporary = `${markerPath}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, JSON.stringify(marker), 'utf8')
  try {
    await rename(temporary, markerPath)
  } catch {
    await rm(markerPath, { force: true })
    await rename(temporary, markerPath)
  }
}

function reportProgress(
  onProgress: (progress: BootstrapProgress) => void,
  state: {
    copiedBytes: number
    totalBytes: number
    currentFile: string
    done: boolean
    progress?: number
    error?: string
  }
): void {
  onProgress({
    copiedBytes: state.copiedBytes,
    totalBytes: state.totalBytes,
    currentFile: state.currentFile,
    progress:
      state.done
        ? 1
        : state.progress ??
          (state.totalBytes > 0
            ? Math.min(0.99, state.copiedBytes / state.totalBytes)
            : 0),
    done: state.done,
    error: state.error
  })
}

async function resolveSourceManifest(
  files: PayloadFile[],
  metadataFingerprint: string,
  marker: CompletionMarker | null,
  totalBytes: number,
  onProgress: (progress: BootstrapProgress) => void
): Promise<HashedPayloadFile[]> {
  if (
    marker?.sourceFingerprint === metadataFingerprint &&
    marker.fileCount === files.length &&
    marker.totalBytes === totalBytes &&
    manifestMatchesFiles(files, marker.files)
  ) {
    const byPath = new Map(marker.files.map((file) => [file.path, file]))
    return files.map((file) => ({
      ...file,
      sha256: byPath.get(file.relativePath)?.sha256 ?? ''
    }))
  }

  const result: HashedPayloadFile[] = []
  let processedBytes = 0
  let lastReport = 0
  for (const file of files) {
    const sha256 = await hashFile(file.absolutePath)
    result.push({ ...file, sha256 })
    processedBytes += file.size
    const now = Date.now()
    if (now - lastReport >= PROGRESS_REPORT_INTERVAL_MS || result.length === files.length) {
      lastReport = now
      reportProgress(onProgress, {
        copiedBytes: processedBytes,
        totalBytes,
        currentFile: `校验源文件 ${file.relativePath}`,
        done: false,
        progress: totalBytes > 0 ? (processedBytes / totalBytes) * 0.18 : 0
      })
    }
  }
  return result
}

type TargetState = 'ok' | 'missing' | 'mismatch' | 'protected'

async function inspectTargetFiles(
  target: string,
  files: HashedPayloadFile[],
  totalBytes: number,
  onProgress: (progress: BootstrapProgress) => void
): Promise<Map<string, TargetState>> {
  const states = new Map<string, TargetState>()
  let processedBytes = 0
  let lastReport = 0

  for (const file of files) {
    const destination = path.resolve(target, ...file.relativePath.split('/'))
    const copiedSize = await fileSize(destination)
    if (isProtectedUserPath(file.relativePath)) {
      states.set(file.relativePath, copiedSize === null ? 'missing' : 'protected')
    } else if (copiedSize === null) {
      states.set(file.relativePath, 'missing')
    } else if (copiedSize !== file.size) {
      states.set(file.relativePath, 'mismatch')
    } else {
      try {
        states.set(
          file.relativePath,
          (await hashFile(destination)) === file.sha256 ? 'ok' : 'mismatch'
        )
      } catch {
        states.set(file.relativePath, 'mismatch')
      }
    }

    processedBytes += file.size
    const now = Date.now()
    if (
      now - lastReport >= PROGRESS_REPORT_INTERVAL_MS ||
      states.size === files.length
    ) {
      lastReport = now
      reportProgress(onProgress, {
        copiedBytes: Math.min(processedBytes, totalBytes),
        totalBytes,
        currentFile: `检查目标文件 ${file.relativePath}`,
        done: false,
        progress: totalBytes > 0 ? 0.18 + (processedBytes / totalBytes) * 0.27 : 0.18
      })
    }
  }

  return states
}

export async function materializePayload(
  sourceRoot: string,
  targetRoot: string,
  markerPath: string,
  onProgress: (progress: BootstrapProgress) => void
): Promise<PayloadMaterializeResult | null> {
  const source = path.resolve(sourceRoot)
  const target = path.resolve(targetRoot)
  if (!(await directoryExists(path.join(source, 'versions')))) {
    return null
  }

  const files = await collectPayloadFiles(source)
  if (files.length === 0) {
    return null
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  const metadataFingerprint = payloadMetadataFingerprint(source, files)
  const marker = await readMarker(markerPath)
  const hashedFiles = await resolveSourceManifest(
    files,
    metadataFingerprint,
    marker,
    totalBytes,
    onProgress
  )
  const manifest = hashedFiles.map((file) => ({
    path: file.relativePath,
    size: file.size,
    sha256: file.sha256
  }))
  const fingerprint = manifestFingerprint(manifest)
  const targetVersionsPresent = await directoryExists(path.join(target, 'versions'))
  const targetStates = await inspectTargetFiles(
    target,
    hashedFiles,
    totalBytes,
    onProgress
  )
  const allTargetsReady = hashedFiles.every((file) => {
    const state = targetStates.get(file.relativePath)
    return state === 'ok' || state === 'protected'
  })

  if (
    targetVersionsPresent &&
    marker?.fingerprint === fingerprint &&
    marker.sourceFingerprint === metadataFingerprint &&
    marker.fileCount === files.length &&
    marker.totalBytes === totalBytes &&
    allTargetsReady
  ) {
    reportProgress(onProgress, {
      copiedBytes: totalBytes,
      totalBytes,
      currentFile: '游戏文件完整性校验通过',
      done: true
    })
    return {
      root: target,
      repaired: false,
      copiedFiles: 0,
      skippedFiles: files.length,
      protectedFiles: hashedFiles.filter((file) =>
        isProtectedUserPath(file.relativePath)
      ).length,
      totalFiles: files.length,
      totalBytes,
      fingerprint,
      markerPath
    }
  }

  await mkdir(target, { recursive: true })
  let copiedBytes = 0
  let copiedFiles = 0
  let skippedFiles = 0
  let protectedFiles = 0
  let lastReport = 0
  reportProgress(onProgress, {
    copiedBytes: 0,
    totalBytes,
    currentFile: marker ? '正在修复未完成的游戏文件' : '正在注入游戏文件',
    done: false,
    progress: 0.45
  })

  try {
    for (const file of hashedFiles) {
      const destination = path.resolve(target, ...file.relativePath.split('/'))
      const targetPrefix = `${target}${path.sep}`
      if (!destination.startsWith(targetPrefix)) {
        throw new Error(`拒绝写入游戏目录之外的路径：${file.relativePath}`)
      }

      const state = targetStates.get(file.relativePath) ?? 'missing'
      const protectedUserFile = isProtectedUserPath(file.relativePath)
      if (state === 'ok' || state === 'protected') {
        skippedFiles += 1
        if (protectedUserFile) {
          protectedFiles += 1
        }
        copiedBytes += file.size
      } else {
        await mkdir(path.dirname(destination), { recursive: true })
        await copyFile(file.absolutePath, destination)
        const copiedSize = await fileSize(destination)
        if (copiedSize !== file.size) {
          throw new Error(`文件复制不完整：${file.relativePath}`)
        }
        copiedBytes += file.size
        copiedFiles += 1
      }

      const now = Date.now()
      if (now - lastReport > 300) {
        lastReport = now
        reportProgress(onProgress, {
          copiedBytes,
          totalBytes,
          currentFile: file.relativePath,
          done: false,
          progress:
            totalBytes > 0 ? 0.45 + (copiedBytes / totalBytes) * 0.54 : 0.45
        })
      }
    }

    await writeMarkerAtomically(markerPath, {
      version: MARKER_VERSION,
      fingerprint,
      sourceFingerprint: metadataFingerprint,
      source,
      target,
      completedAt: new Date().toISOString(),
      fileCount: files.length,
      totalBytes,
      files: manifest
    })

    reportProgress(onProgress, {
      copiedBytes: totalBytes,
      totalBytes,
      currentFile: '游戏文件准备完成',
      done: true
    })

    return {
      root: target,
      repaired: Boolean(marker) || targetVersionsPresent,
      copiedFiles,
      skippedFiles,
      protectedFiles,
      totalFiles: files.length,
      totalBytes,
      fingerprint,
      markerPath
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    reportProgress(onProgress, {
      copiedBytes,
      totalBytes,
      currentFile: '游戏文件注入失败',
      done: false,
      error: message
    })
    throw error
  }
}
