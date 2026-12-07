import {
  mkdir,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'

export interface NativeLibrarySource {
  name: string
  jarPath: string
  extractExclude?: string[]
}

export interface NativeExtractionResult {
  files: string[]
  dllFiles: string[]
  bytes: number
  sourceCount: number
}

interface ZipEntry {
  name: string
  compressionMethod: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
  flags: number
}

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const MAX_EOCD_SCAN = 65_557
const MAX_NATIVE_FILE_BYTES = 32 * 1024 * 1024
const MAX_NATIVE_TOTAL_BYTES = 256 * 1024 * 1024

function fail(message: string): never {
  throw new Error(`原生库解压失败：${message}`)
}

function zipEntryName(buffer: Buffer, offset: number, length: number, flags: number): string {
  const raw = buffer.subarray(offset, offset + length)
  if ((flags & 0x0800) !== 0) {
    return raw.toString('utf8')
  }
  return raw.toString('utf8')
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  const minimum = Math.max(0, buffer.length - MAX_EOCD_SCAN)
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      return offset
    }
  }
  return fail('找不到 ZIP 中央目录。')
}

export function readZipEntries(buffer: Buffer): ZipEntry[] {
  if (buffer.length < 22) {
    fail('文件太小，不是有效的 JAR。')
  }
  const eocd = findEndOfCentralDirectory(buffer)
  const entryCount = buffer.readUInt16LE(eocd + 10)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (centralOffset === 0xffffffff || entryCount === 0xffff) {
    fail('暂不支持 ZIP64 格式的原生库。')
  }

  const entries: ZipEntry[] = []
  let offset = centralOffset
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      fail('ZIP 中央目录损坏。')
    }
    const flags = buffer.readUInt16LE(offset + 8)
    const compressionMethod = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localHeaderOffset = buffer.readUInt32LE(offset + 42)
    const nameStart = offset + 46
    if (nameStart + nameLength > buffer.length) {
      fail('ZIP 条目名称越界。')
    }
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      fail('暂不支持 ZIP64 格式的原生库。')
    }
    entries.push({
      name: zipEntryName(buffer, nameStart, nameLength, flags),
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      flags
    })
    offset = nameStart + nameLength + extraLength + commentLength
  }
  return entries
}

function safeZipEntryPath(root: string, entryName: string): string | null {
  const normalized = entryName.replace(/\\/g, '/')
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    return null
  }
  const parts = normalized.split('/')
  if (parts.some((part) => part === '..')) {
    return null
  }
  const resolved = path.resolve(root, ...parts)
  const rootWithSeparator = `${path.resolve(root)}${path.sep}`
  return resolved.startsWith(rootWithSeparator) ? resolved : null
}

function isExcluded(entryName: string, patterns: string[]): boolean {
  const normalized = entryName.replace(/\\/g, '/')
  if (normalized.startsWith('META-INF/')) {
    return true
  }
  return patterns.some((pattern) => {
    const normalizedPattern = pattern.replace(/\\/g, '/')
    if (!normalizedPattern) {
      return false
    }
    if (normalizedPattern.endsWith('/')) {
      return normalized.startsWith(normalizedPattern)
    }
    return normalized === normalizedPattern || normalized.startsWith(`${normalizedPattern}/`)
  })
}

function readZipEntry(buffer: Buffer, entry: ZipEntry): Buffer {
  if (entry.uncompressedSize > MAX_NATIVE_FILE_BYTES) {
    fail(`条目 ${entry.name} 超过单文件大小限制。`)
  }
  const offset = entry.localHeaderOffset
  if (
    offset + 30 > buffer.length ||
    buffer.readUInt32LE(offset) !== LOCAL_SIGNATURE
  ) {
    fail(`条目 ${entry.name} 的本地文件头损坏。`)
  }
  const nameLength = buffer.readUInt16LE(offset + 26)
  const extraLength = buffer.readUInt16LE(offset + 28)
  const dataStart = offset + 30 + nameLength + extraLength
  const dataEnd = dataStart + entry.compressedSize
  if (dataEnd > buffer.length) {
    fail(`条目 ${entry.name} 的数据越界。`)
  }
  const compressed = buffer.subarray(dataStart, dataEnd)
  let data: Buffer
  if (entry.compressionMethod === 0) {
    data = compressed
  } else if (entry.compressionMethod === 8) {
    data = inflateRawSync(compressed)
  } else {
    fail(`条目 ${entry.name} 使用了不支持的压缩方式 ${entry.compressionMethod}。`)
  }
  if (data.length !== entry.uncompressedSize) {
    fail(`条目 ${entry.name} 解压后大小不一致。`)
  }
  return data
}

export async function extractNativeLibraries(
  sources: NativeLibrarySource[],
  nativesDir: string
): Promise<NativeExtractionResult> {
  const root = path.resolve(nativesDir)
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })

  const files: string[] = []
  const dllFiles: string[] = []
  const seen = new Set<string>()
  let bytes = 0

  for (const source of sources) {
    let archive: Buffer
    try {
      archive = await readFile(source.jarPath)
    } catch (error) {
      fail(`无法读取 ${source.jarPath}：${error instanceof Error ? error.message : String(error)}`)
    }

    for (const entry of readZipEntries(archive)) {
      if (
        entry.name.endsWith('/') ||
        isExcluded(entry.name, source.extractExclude ?? [])
      ) {
        continue
      }
      const destination = safeZipEntryPath(root, entry.name)
      if (!destination) {
        fail(`发现不安全的 ZIP 路径：${entry.name}`)
      }
      const normalized = entry.name.replace(/\\/g, '/')
      if (seen.has(normalized.toLowerCase())) {
        continue
      }
      const data = readZipEntry(archive, entry)
      if (bytes + data.length > MAX_NATIVE_TOTAL_BYTES) {
        fail('原生库总大小超过安全限制。')
      }
      await mkdir(path.dirname(destination), { recursive: true })
      await writeFile(destination, data)
      seen.add(normalized.toLowerCase())
      files.push(normalized)
      bytes += data.length
      if (/\.dll$/i.test(normalized)) {
        dllFiles.push(normalized)
      }
    }
  }

  return {
    files,
    dllFiles,
    bytes,
    sourceCount: sources.length
  }
}
