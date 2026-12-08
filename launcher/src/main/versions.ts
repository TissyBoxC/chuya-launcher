import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { VersionInfo, VersionLoader } from '../shared/types'
import { AppError } from './errors'
import { pathExists } from './paths'
import { isSafeVersionId } from './validation'

export interface VersionRule {
  action: 'allow' | 'disallow'
  os?: {
    name?: string
    arch?: string
    version?: string
  }
  features?: Record<string, boolean>
}

export interface VersionArgument {
  rules?: VersionRule[]
  value: string | string[]
}

export interface LibraryDownload {
  path?: string
  sha1?: string
  size?: number
  url?: string
}

export interface VersionLibrary {
  name: string
  downloads?: {
    artifact?: LibraryDownload
    classifiers?: Record<string, LibraryDownload>
  }
  natives?: Record<string, string>
  rules?: VersionRule[]
  extract?: {
    exclude?: string[]
  }
}

export interface RawVersionJson {
  id?: string
  inheritsFrom?: string
  mainClass?: string
  type?: string
  assets?: string
  assetIndex?: {
    id?: string
    sha1?: string
    size?: number
    totalSize?: number
    url?: string
  }
  libraries?: VersionLibrary[]
  arguments?: {
    game?: Array<string | VersionArgument>
    jvm?: Array<string | VersionArgument>
  }
  minecraftArguments?: string
  javaVersion?: {
    component?: string
    majorVersion?: number
  }
  logging?: {
    client?: {
      argument?: string
      file?: {
        id?: string
        sha1?: string
        size?: number
        url?: string
      }
      type?: string
    }
  }
  jar?: string
  releaseTime?: string
  time?: string
}

export interface MergedVersion {
  id: string
  type: string
  mainClass: string
  assets: string
  assetIndexId: string
  libraries: VersionLibrary[]
  gameArguments: Array<string | VersionArgument>
  jvmArguments: Array<string | VersionArgument>
  minecraftArguments?: string
  javaMajor: number
  jar?: string
  logging?: RawVersionJson['logging']
  rawChain: RawVersionJson[]
}

export interface ResolvedVersion {
  folderName: string
  versionDir: string
  gameDir: string
  isolated: boolean
  jsonPath: string
  clientJarPath: string
  assetsDir: string
  assetIndexPath: string
  modCount: number
  mcVersion: string
  loader: VersionLoader
  loaderVersion?: string
  merged: MergedVersion
  info: VersionInfo
}

const LOADER_ARG_KEYS = {
  neoForge: '--fml.neoForgeVersion',
  forge: '--fml.forgeVersion',
  fabric: '--fabric.version'
} as const

function asArray<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value : []
}

async function findVersionJson(versionDir: string, folderName: string): Promise<string> {
  const exact = path.join(versionDir, `${folderName}.json`)
  if (await pathExists(exact)) {
    return exact
  }

  const entries = await readdir(versionDir, { withFileTypes: true })
  const jsonFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => path.join(versionDir, entry.name))

  if (jsonFiles.length === 0) {
    throw new Error(`版本目录 ${folderName} 中没有 JSON 文件。`)
  }

  for (const candidate of jsonFiles) {
    try {
      const parsed = JSON.parse(await readFile(candidate, 'utf8')) as RawVersionJson
      if (parsed.id === folderName) {
        return candidate
      }
    } catch {
      // Keep looking for a parseable version file.
    }
  }

  return jsonFiles[0] as string
}

async function readJson(file: string): Promise<RawVersionJson> {
  return JSON.parse(await readFile(file, 'utf8')) as RawVersionJson
}

function mergeLibraries(
  parent: VersionLibrary[],
  child: VersionLibrary[]
): VersionLibrary[] {
  const merged = new Map<string, VersionLibrary>()
  for (const library of [...parent, ...child]) {
    merged.set(library.name, library)
  }
  return [...merged.values()]
}

function resolveArgumentStrings(entries: Array<string | VersionArgument> | undefined): string[] {
  const result: string[] = []
  for (const entry of asArray(entries)) {
    if (typeof entry === 'string') {
      result.push(entry)
    } else {
      const values = Array.isArray(entry.value) ? entry.value : [entry.value]
      result.push(...values)
    }
  }
  return result
}

function findArgumentValue(args: string[], key: string): string | undefined {
  const index = args.indexOf(key)
  if (index >= 0 && index + 1 < args.length) {
    return args[index + 1]
  }
  return undefined
}

function detectMcVersion(chain: RawVersionJson[], allArguments: string[]): string {
  const fmlVersion = findArgumentValue(allArguments, '--fml.mcVersion')
  if (fmlVersion) {
    return fmlVersion
  }

  for (const entry of chain) {
    if (entry.id && /^1\.\d+(?:\.\d+)?$/.test(entry.id)) {
      return entry.id
    }
  }

  for (const entry of chain) {
    const match = entry.id?.match(/(?:^|[-_])(1\.\d+(?:\.\d+)?)(?:$|[-_])/)
    if (match?.[1]) {
      return match[1]
    }
  }

  return '未知'
}

function parseMcVersion(
  mcVersion: string
): { major: number; minor: number; patch: number } | null {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(mcVersion.trim())
  if (!match) {
    return null
  }
  return {
    major: Number.parseInt(match[1] ?? '', 10),
    minor: Number.parseInt(match[2] ?? '', 10),
    patch: Number.parseInt(match[3] ?? '0', 10)
  }
}

/**
 * Infers the minimum Java major from the Minecraft version when a version JSON
 * omits `javaVersion.majorVersion`. Unknown versions intentionally return 0 so
 * the caller can fall back to the backend recommendation instead of assuming 8.
 */
export function inferJavaMajorForMcVersion(mcVersion: string): number {
  const parsed = parseMcVersion(mcVersion)
  if (!parsed || parsed.major !== 1) {
    return 0
  }
  if (parsed.minor > 20 || (parsed.minor === 20 && parsed.patch >= 5)) {
    return 21
  }
  if (parsed.minor >= 18) {
    return 17
  }
  if (parsed.minor >= 17) {
    return 16
  }
  if (parsed.minor >= 1) {
    return 8
  }
  return 0
}

function detectLoader(
  mainClass: string,
  chain: RawVersionJson[],
  allArguments: string[]
): { loader: VersionLoader; version?: string } {
  const combined = `${mainClass} ${chain.map((entry) => entry.id ?? '').join(' ')}`.toLowerCase()
  const neoVersion =
    findArgumentValue(allArguments, LOADER_ARG_KEYS.neoForge) ??
    chain
      .map((entry) => entry.id ?? '')
      .join(' ')
      .match(/neoforge[-_]?([\d.]+)/i)?.[1]

  if (
    combined.includes('neoforge') ||
    combined.includes('bootstraplauncher') ||
    allArguments.includes(LOADER_ARG_KEYS.neoForge)
  ) {
    return { loader: 'NeoForge', version: neoVersion }
  }

  if (combined.includes('forge') || allArguments.includes(LOADER_ARG_KEYS.forge)) {
    return {
      loader: 'Forge',
      version:
        findArgumentValue(allArguments, LOADER_ARG_KEYS.forge) ??
        combined.match(/forge[-_]?([\d.]+)/i)?.[1]
    }
  }
  if (combined.includes('fabric')) {
    return {
      loader: 'Fabric',
      version:
        findArgumentValue(allArguments, LOADER_ARG_KEYS.fabric) ??
        combined.match(/fabric[-_]?([\d.]+)/i)?.[1]
    }
  }
  if (combined.includes('quilt')) {
    return { loader: 'Quilt' }
  }
  if (!mainClass) {
    return { loader: 'Unknown' }
  }
  return { loader: 'Vanilla' }
}

async function resolveChain(
  gameRoot: string,
  folderName: string,
  seen = new Set<string>()
): Promise<{
  folderName: string
  versionDir: string
  jsonPath: string
  chain: RawVersionJson[]
  merged: MergedVersion
}> {
  if (seen.has(folderName.toLowerCase())) {
    throw new Error(`版本继承出现循环：${folderName}`)
  }
  seen.add(folderName.toLowerCase())

  const versionDir = path.join(gameRoot, 'versions', folderName)
  if (!(await pathExists(versionDir))) {
    throw new Error(`版本目录不存在：${versionDir}`)
  }

  const jsonPath = await findVersionJson(versionDir, folderName)
  const child = await readJson(jsonPath)
  let parentChain: RawVersionJson[] = []
  let parentMerged: MergedVersion | null = null

  if (child.inheritsFrom) {
    const parent = await resolveChain(gameRoot, child.inheritsFrom, seen)
    parentChain = parent.chain
    parentMerged = parent.merged
  }

  const chain = [...parentChain, child]
  const allArguments = [
    ...resolveArgumentStrings(parentMerged?.jvmArguments),
    ...resolveArgumentStrings(parentMerged?.gameArguments),
    ...resolveArgumentStrings(child.arguments?.jvm),
    ...resolveArgumentStrings(child.arguments?.game),
    ...(child.minecraftArguments ? [child.minecraftArguments] : [])
  ]
  const mcVersion = detectMcVersion(chain, allArguments)
  const inheritedJavaMajor =
    parentMerged && parentMerged.javaMajor > 0
      ? parentMerged.javaMajor
      : undefined

  const merged: MergedVersion = {
    id: child.id ?? folderName,
    type: child.type ?? parentMerged?.type ?? 'release',
    mainClass: child.mainClass ?? parentMerged?.mainClass ?? '',
    assets: child.assets ?? parentMerged?.assets ?? 'legacy',
    assetIndexId:
      child.assetIndex?.id ??
      parentMerged?.assetIndexId ??
      child.assets ??
      parentMerged?.assets ??
      'legacy',
    libraries: mergeLibraries(
      parentMerged?.libraries ?? [],
      child.libraries ?? []
    ),
    gameArguments: [
      ...(parentMerged?.gameArguments ?? []),
      ...(child.arguments?.game ?? [])
    ],
    jvmArguments: [
      ...(parentMerged?.jvmArguments ?? []),
      ...(child.arguments?.jvm ?? [])
    ],
    minecraftArguments:
      child.minecraftArguments ?? parentMerged?.minecraftArguments,
    javaMajor:
      child.javaVersion?.majorVersion ??
      inheritedJavaMajor ??
      inferJavaMajorForMcVersion(mcVersion),
    jar: child.jar ?? parentMerged?.jar,
    logging: child.logging ?? parentMerged?.logging,
    rawChain: chain
  }

  return {
    folderName,
    versionDir,
    jsonPath,
    chain,
    merged
  }
}

export function ruleMatches(
  rule: VersionRule,
  features: Record<string, boolean> = {}
): boolean {
  if (rule.os?.name) {
    const expected = rule.os.name.toLowerCase()
    const actual = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux'
    if (expected !== actual) {
      return false
    }
  }
  if (rule.os?.arch) {
    const expected = rule.os.arch.toLowerCase()
    const actual = process.arch.toLowerCase()
    const normalizedActual =
      actual === 'x64' ? 'x86_64' : actual === 'ia32' ? 'x86' : actual
    if (expected !== actual && expected !== normalizedActual) {
      return false
    }
  }
  if (rule.features) {
    for (const [key, expected] of Object.entries(rule.features)) {
      if (Boolean(features[key]) !== expected) {
        return false
      }
    }
  }
  return true
}

export function rulesAllow(
  rules: VersionRule[] | undefined,
  features: Record<string, boolean> = {}
): boolean {
  if (!rules || rules.length === 0) {
    return true
  }
  let allowed = false
  for (const rule of rules) {
    if (ruleMatches(rule, features)) {
      allowed = rule.action === 'allow'
    }
  }
  return allowed
}

export function mavenPath(coordinate: string): string {
  const [group, artifact, version, classifier] = coordinate.split(':')
  if (!group || !artifact || !version) {
    return ''
  }
  const fileName = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.jar`
  return path.join(
    ...group.split('.'),
    artifact,
    version,
    fileName
  )
}

export interface ResolvedLibrary {
  name: string
  relativePath: string
  fullPath: string
  exists: boolean
  native: boolean
  classifier?: string
  extractExclude?: string[]
}

function platformName(platform: string = process.platform): string {
  return platform === 'win32' ? 'windows' : platform === 'darwin' ? 'osx' : 'linux'
}

export function nativeClassifierOf(libraryName: string): string {
  return libraryName.split(':')[3] ?? ''
}

export function nativeClassifierMatches(
  classifier: string,
  platform: string = process.platform,
  arch: string = process.arch
): boolean {
  const normalized = classifier.toLowerCase()
  if (platform === 'win32') {
    if (arch === 'x64') return normalized === 'natives-windows'
    if (arch === 'arm64') return normalized === 'natives-windows-arm64'
    if (arch === 'ia32') return normalized === 'natives-windows-x86'
    return false
  }
  if (platform === 'darwin') {
    if (arch === 'arm64') return normalized === 'natives-macos-arm64'
    if (arch === 'x64' || arch === 'ia32') {
      return normalized === 'natives-macos' || normalized === 'natives-macos-patch'
    }
    return false
  }
  if (platform === 'linux') {
    if (arch === 'arm64') return normalized === 'natives-linux-arm64'
    if (arch === 'ia32') return normalized === 'natives-linux-x86'
    return normalized === 'natives-linux'
  }
  return normalized === `natives-${platformName(platform)}`
}

function nativeArchivePath(
  library: VersionLibrary,
  nodePlatform: string,
  osName: string,
  arch: string
): {
  relativePath: string
  classifier: string
  extractExclude?: string[]
  fromNativesMap: boolean
} | null {
  const nat = library.natives?.[osName]
  if (nat) {
    const classifier = nat.replace(
      '${arch}',
      arch === 'x64' ? '64' : arch === 'ia32' ? '32' : arch
    )
    const pathFromDownload = library.downloads?.classifiers?.[classifier]?.path
    return pathFromDownload
      ? {
          relativePath: pathFromDownload,
          classifier,
          extractExclude: library.extract?.exclude,
          fromNativesMap: true
        }
      : null
  }

  const classifier = nativeClassifierOf(library.name)
  if (!classifier.startsWith('natives-')) {
    return null
  }
  if (!nativeClassifierMatches(classifier, nodePlatform, arch)) {
    return null
  }
  const relativePath =
    library.downloads?.artifact?.path ??
    mavenPath(library.name)
  return relativePath
    ? {
        relativePath,
        classifier,
        extractExclude: library.extract?.exclude,
        fromNativesMap: false
      }
    : null
}

export async function collectLibraries(
  gameRoot: string,
  libraries: VersionLibrary[],
  features: Record<string, boolean> = {}
): Promise<ResolvedLibrary[]> {
  const result: ResolvedLibrary[] = []
  const seen = new Set<string>()

  for (const library of libraries) {
    if (!rulesAllow(library.rules, features)) {
      continue
    }

    const osName = platformName()
    const nativeArchive = nativeArchivePath(
      library,
      process.platform,
      osName,
      process.arch
    )
    const classifier = nativeClassifierOf(library.name)
    const declaredNative = Boolean(library.natives?.[osName])
    if (!nativeArchive && (declaredNative || classifier.startsWith('natives-'))) {
      // Native entries for another architecture must never leak into either
      // the classpath or the native extraction list.
      continue
    }

    const add = async (
      relativePath: string,
      native: boolean,
      nativeClassifier?: string,
      extractExclude?: string[]
    ): Promise<void> => {
      const normalized = relativePath.replace(/\//g, path.sep)
      const fullPath = path.join(gameRoot, 'libraries', normalized)
      const key = `${native ? 'native:' : 'class:'}${fullPath.toLowerCase()}`
      if (seen.has(key)) {
        return
      }
      seen.add(key)
      result.push({
        name: library.name,
        relativePath: normalized,
        fullPath,
        exists: await pathExists(fullPath),
        native,
        classifier: nativeClassifier,
        extractExclude
      })
    }

    if (nativeArchive?.fromNativesMap) {
      const basePath =
        library.downloads?.artifact?.path ??
        mavenPath(library.name)
      if (basePath) {
        await add(basePath, false)
      }
      await add(
        nativeArchive.relativePath,
        true,
        nativeArchive.classifier,
        nativeArchive.extractExclude
      )
      continue
    }

    if (nativeArchive) {
      await add(
        nativeArchive.relativePath,
        true,
        nativeArchive.classifier,
        nativeArchive.extractExclude
      )
      continue
    }

    const relativePath =
      library.downloads?.artifact?.path ??
      mavenPath(library.name)
    if (relativePath) {
      await add(relativePath, false)
    }
  }

  return result
}

async function resolveClientJar(
  gameRoot: string,
  folderName: string,
  chain: RawVersionJson[],
  merged: MergedVersion
): Promise<string> {
  const candidates: string[] = []
  if (merged.jar) {
    candidates.push(path.join(gameRoot, 'versions', merged.jar, `${merged.jar}.jar`))
  }
  candidates.push(path.join(gameRoot, 'versions', folderName, `${folderName}.jar`))
  for (const entry of chain) {
    if (entry.id) {
      candidates.push(path.join(gameRoot, 'versions', entry.id, `${entry.id}.jar`))
      if (entry.jar) {
        candidates.push(path.join(gameRoot, 'versions', entry.jar, `${entry.jar}.jar`))
      }
    }
  }
  for (const candidate of candidates) {
    if (await pathExists(candidate)) {
      return candidate
    }
  }
  return candidates[0] ?? ''
}

async function countMods(gameDir: string): Promise<number> {
  try {
    const entries = await readdir(path.join(gameDir, 'mods'), { withFileTypes: true })
    return entries.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.jar')).length
  } catch {
    return 0
  }
}

export async function resolveVersion(
  gameRoot: string,
  folderName: string
): Promise<ResolvedVersion> {
  if (!isSafeVersionId(folderName)) {
    throw new AppError(
      'VERSION_ID_INVALID',
      '版本标识无效，不能包含路径分隔符或特殊字符。'
    )
  }
  const chain = await resolveChain(gameRoot, folderName)
  const { merged, versionDir, jsonPath } = chain
  const isolated =
    (await pathExists(path.join(versionDir, 'mods'))) ||
    (await pathExists(path.join(versionDir, 'options.txt'))) ||
    (await pathExists(path.join(versionDir, 'config'))) ||
    (await pathExists(path.join(versionDir, 'saves')))
  const gameDir = isolated ? versionDir : gameRoot
  const assetsDir = path.join(gameRoot, 'assets')
  const assetIndexPath = path.join(assetsDir, 'indexes', `${merged.assetIndexId}.json`)
  const clientJarPath = await resolveClientJar(
    gameRoot,
    folderName,
    chain.chain,
    merged
  )
  const allArgs = [
    ...resolveArgumentStrings(merged.gameArguments),
    ...resolveArgumentStrings(merged.jvmArguments)
  ]
  const mcVersion = detectMcVersion(chain.chain, allArgs)
  const loader = detectLoader(merged.mainClass, chain.chain, allArgs)
  const libraries = await collectLibraries(gameRoot, merged.libraries)
  const missingLibraries = libraries.filter((library) => !library.exists)
  const modCount = await countMods(gameDir)

  let problem: string | undefined
  if (!merged.mainClass) {
    problem = '版本 JSON 缺少 mainClass。'
  } else if (!(await pathExists(clientJarPath))) {
    problem = '找不到客户端主 JAR。'
  } else if (!(await pathExists(assetIndexPath))) {
    problem = `缺少资源索引 ${merged.assetIndexId}.json。`
  } else if (missingLibraries.length > 0) {
    problem = `缺少 ${missingLibraries.length} 个 Windows 运行库。`
  } else if (!merged.libraries.length) {
    problem = '版本 JSON 没有可用的运行库。'
  }

  const info: VersionInfo = {
    id: merged.id,
    folderName,
    mcVersion,
    loader: loader.loader,
    loaderVersion: loader.version,
    type: merged.type,
    mainClass: merged.mainClass,
    javaMajor: merged.javaMajor,
    gameDir,
    isolated,
    modCount,
    clientJar: clientJarPath,
    runnable: !problem,
    problem
  }

  return {
    folderName,
    versionDir,
    gameDir,
    isolated,
    jsonPath,
    clientJarPath,
    assetsDir,
    assetIndexPath,
    modCount,
    mcVersion,
    loader: loader.loader,
    loaderVersion: loader.version,
    merged,
    info
  }
}

export async function scanVersions(gameRoot: string): Promise<VersionInfo[]> {
  const versionsDir = path.join(gameRoot, 'versions')
  let entries
  try {
    entries = await readdir(versionsDir, { withFileTypes: true })
  } catch {
    return []
  }

  const infos: VersionInfo[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue
    }
    try {
      const resolved = await resolveVersion(gameRoot, entry.name)
      infos.push(resolved.info)
    } catch {
      infos.push({
        id: entry.name,
        folderName: entry.name,
        mcVersion: '未知',
        loader: 'Unknown',
        type: 'unknown',
        mainClass: '',
        javaMajor: 0,
        gameDir: path.join(versionsDir, entry.name),
        isolated: false,
        modCount: 0,
        clientJar: '',
        runnable: false,
        problem: '版本 JSON 无法解析。'
      })
    }
  }

  return infos.sort((a, b) => {
    if (a.runnable !== b.runnable) return a.runnable ? -1 : 1
    return a.folderName.localeCompare(b.folderName, undefined, { numeric: true })
  })
}

export function reconcileVersionSelection(
  versions: VersionInfo[],
  currentVersionId: string
): string {
  if (
    currentVersionId &&
    versions.some((version) => version.folderName === currentVersionId)
  ) {
    return currentVersionId
  }
  return versions.find((version) => version.runnable)?.folderName ?? ''
}
