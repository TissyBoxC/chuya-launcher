import { execFile } from 'node:child_process'
import { access, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { JavaInstall, VersionInfo } from '../shared/types'
import { is64BitJavaArchitecture } from '../shared/java-arch'
import { logLine } from './logger'
import { inferJavaMajorForMcVersion } from './versions'

const execFileAsync = promisify(execFile)

interface JavaProperties {
  version: string
  vendor?: string
  architecture: string
}

function parseJavaMajor(version: string): number {
  if (version.startsWith('1.')) {
    return Number.parseInt(version.split('.')[1] ?? '0', 10) || 0
  }
  return Number.parseInt(version.split(/[.+-]/)[0] ?? '0', 10) || 0
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

function bundledRuntimeRoot(): string {
  return process.resourcesPath
    ? path.join(process.resourcesPath, 'runtime', 'win32-x64')
    : ''
}

function candidateRoots(): string[] {
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const localAppData = process.env.LOCALAPPDATA || ''
  const userProfile = process.env.USERPROFILE || ''

  return [
    bundledRuntimeRoot(),
    process.env.JAVA_HOME || '',
    path.join(programFiles, 'Java'),
    path.join(programFiles, 'Eclipse Adoptium'),
    path.join(programFiles, 'Microsoft'),
    path.join(programFiles, 'Amazon Corretto'),
    path.join(programFiles, 'Zulu'),
    path.join(programFiles, 'BellSoft'),
    path.join(programFiles, 'Semeru'),
    path.join(programFiles, 'IBM'),
    path.join(programFiles, 'RedHat'),
    path.join(programFilesX86, 'Java'),
    path.join(localAppData, 'Programs', 'Eclipse Adoptium'),
    path.join(localAppData, 'Programs', 'Microsoft'),
    path.join(userProfile, '.jdks'),
    path.join(userProfile, '.gradle', 'jdks'),
    path.join(userProfile, 'scoop', 'apps', 'openjdk'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'lib')
  ].filter(Boolean)
}

async function resolveJavaFromPath(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('where.exe', ['java.exe'], {
      windowsHide: true,
      timeout: 3_000,
      encoding: 'utf8'
    })
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

async function collectCandidates(): Promise<Array<{ path: string; source: string }>> {
  const result: Array<{ path: string; source: string }> = []
  const seen = new Set<string>()

  const add = (javaPath: string, source: string): void => {
    const key = javaPath.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      result.push({ path: javaPath, source })
    }
  }

  for (const javaPath of await resolveJavaFromPath()) {
    add(javaPath, 'PATH')
  }

  for (const root of candidateRoots()) {
    const bundled = root !== '' && root === bundledRuntimeRoot()
    const directorySource = bundled ? '启动器内置 Java 21' : '常见 JDK 安装目录'
    const direct = path.join(root, 'bin', 'java.exe')
    if (await isExecutable(direct)) {
      add(
        direct,
        bundled
          ? '启动器内置 Java 21'
          : path.basename(root).toLowerCase().includes('jdk')
            ? 'JAVA_HOME / JDK 目录'
            : 'JDK 目录'
      )
      continue
    }

    let entries
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) {
        continue
      }
      const entryRoot = path.join(root, entry.name)
      const entryJava = path.join(entryRoot, 'bin', 'java.exe')
      if (await isExecutable(entryJava)) {
        add(entryJava, directorySource)
      }
    }
  }

  return result
}

export async function probeJava(javaPath: string, source = '手动选择'): Promise<JavaInstall> {
  if (!(await isExecutable(javaPath))) {
    throw new Error(`Java 可执行文件不存在：${javaPath}`)
  }

  let properties: JavaProperties = {
    version: '',
    architecture: process.arch,
    vendor: undefined
  }

  try {
    const { stdout, stderr } = await execFileAsync(
      javaPath,
      ['-XshowSettings:properties', '-version'],
      {
        windowsHide: true,
        timeout: 8_000,
        maxBuffer: 2 * 1024 * 1024,
        encoding: 'utf8'
      }
    )
    const output = `${stdout}\n${stderr}`
    const property = (name: string): string => {
      const match = output.match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)$`, 'm'))
      return match?.[1]?.trim() ?? ''
    }
    properties = {
      version: property('java.version'),
      architecture: property('os.arch') || process.arch,
      vendor: property('java.vendor') || undefined
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`无法读取 Java 版本：${message}`)
  }

  if (!properties.version) {
    throw new Error('Java 返回了空的版本信息。')
  }

  const major = parseJavaMajor(properties.version)
  if (!major) {
    throw new Error(`无法识别 Java 版本：${properties.version}`)
  }

  return {
    path: path.resolve(javaPath),
    version: properties.version,
    major,
    architecture: properties.architecture,
    vendor: properties.vendor,
    source
  }
}

export async function scanJavaInstalls(selectedPath?: string): Promise<JavaInstall[]> {
  const candidates = await collectCandidates()
  if (selectedPath) {
    candidates.unshift({ path: selectedPath, source: '当前设置' })
  }

  const found: JavaInstall[] = []
  const seen = new Set<string>()

  for (const candidate of candidates) {
    try {
      const canonical = await realpath(candidate.path).catch(() => candidate.path)
      const key = canonical.toLowerCase()
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      const install = await probeJava(candidate.path, candidate.source)
      found.push(install)
    } catch (error) {
      await logLine('java', `Skipping ${candidate.path}: ${String(error)}`)
    }
  }

  return found.sort((a, b) => {
    if (b.major !== a.major) return b.major - a.major
    return b.version.localeCompare(a.version, undefined, { numeric: true })
  })
}

export function chooseBestJava(installs: JavaInstall[], requiredMajor: number): JavaInstall | null {
  if (installs.length === 0) {
    return null
  }
  const sixtyFourBit = installs.filter((install) =>
    is64BitJavaArchitecture(install.architecture)
  )
  const candidates = sixtyFourBit.length > 0 ? sixtyFourBit : installs
  const exact = candidates.find((install) => install.major === requiredMajor)
  if (exact) {
    return exact
  }
  const newer = candidates
    .filter((install) => install.major > requiredMajor)
    .sort((a, b) => {
      if (a.major !== b.major) return a.major - b.major
      return a.version.localeCompare(b.version, undefined, { numeric: true })
    })
  return newer[0] ?? candidates[0] ?? null
}

export function requiredJavaMajorForVersion(
  version: VersionInfo | null | undefined,
  recommendedMajor: number
): number {
  if (version && version.javaMajor > 0) {
    return version.javaMajor
  }
  const inferred =
    (version && inferJavaMajorForMcVersion(version.mcVersion)) || 0
  if (inferred > 0) {
    return inferred
  }
  return recommendedMajor > 0 ? recommendedMajor : 8
}

export type JavaSelectionErrorCode =
  | 'JAVA_NOT_FOUND'
  | 'JAVA_TOO_OLD'
  | 'JAVA_ARCH_UNSUPPORTED'

export interface JavaSelection {
  selected: JavaInstall | null
  replacement: JavaInstall | null
  error: JavaSelectionErrorCode | null
}

export function resolveJavaForVersion(
  installs: JavaInstall[],
  configured: JavaInstall | null,
  requiredMajor: number,
  platform: NodeJS.Platform = process.platform
): JavaSelection {
  if (
    configured &&
    isJavaUsableForVersion(configured, requiredMajor, platform)
  ) {
    return { selected: configured, replacement: null, error: null }
  }

  const replacement = chooseBestJava(installs, requiredMajor)
  if (
    replacement &&
    isJavaUsableForVersion(replacement, requiredMajor, platform)
  ) {
    return { selected: replacement, replacement, error: null }
  }

  if (configured) {
    if (configured.major < requiredMajor) {
      return { selected: null, replacement: null, error: 'JAVA_TOO_OLD' }
    }
    return {
      selected: null,
      replacement: null,
      error: 'JAVA_ARCH_UNSUPPORTED'
    }
  }

  if (replacement && replacement.major >= requiredMajor) {
    return {
      selected: null,
      replacement: null,
      error: 'JAVA_ARCH_UNSUPPORTED'
    }
  }

  return { selected: null, replacement: null, error: 'JAVA_NOT_FOUND' }
}

export function isJavaUsableForVersion(
  java: JavaInstall,
  requiredMajor: number,
  platform: NodeJS.Platform = process.platform
): boolean {
  return (
    java.major >= requiredMajor &&
    (platform !== 'win32' ||
      is64BitJavaArchitecture(java.architecture))
  )
}
