import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VersionLibrary } from '../src/main/versions'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => process.env.TEMP ?? 'C:\\Temp',
    getAppPath: () => process.cwd()
  }
}))

const {
  collectLibraries,
  inferJavaMajorForMcVersion,
  nativeClassifierMatches,
  reconcileVersionSelection,
  resolveVersion
} = await import('../src/main/versions')

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-versions-'))
  temporaryDirectories.push(directory)
  return directory
}

async function writeVersionJson(
  gameRoot: string,
  folder: string,
  json: Record<string, unknown>
): Promise<string> {
  const versionDir = path.join(gameRoot, 'versions', folder)
  await mkdir(versionDir, { recursive: true })
  const jsonPath = path.join(versionDir, `${folder}.json`)
  await writeFile(jsonPath, JSON.stringify(json), 'utf8')
  return versionDir
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

function allowWindows() {
  return [{ action: 'allow' as const, os: { name: 'windows' } }]
}

describe('native library selection', () => {
  it('selects only the native classifier matching the current CPU architecture', () => {
    expect(nativeClassifierMatches('natives-windows', 'win32', 'x64')).toBe(true)
    expect(nativeClassifierMatches('natives-windows-arm64', 'win32', 'x64')).toBe(false)
    expect(nativeClassifierMatches('natives-windows-x86', 'win32', 'x64')).toBe(false)
    expect(nativeClassifierMatches('natives-windows-arm64', 'win32', 'arm64')).toBe(true)
    expect(nativeClassifierMatches('natives-windows-x86', 'win32', 'ia32')).toBe(true)
    expect(nativeClassifierMatches('natives-macos', 'darwin', 'x64')).toBe(true)
    expect(nativeClassifierMatches('natives-macos-arm64', 'darwin', 'arm64')).toBe(true)
    expect(nativeClassifierMatches('natives-linux', 'linux', 'x64')).toBe(true)
  })

  it('keeps modern native entries out of the classpath while retaining the base artifact', async () => {
    const libraries: VersionLibrary[] = [
      {
        name: 'org.lwjgl:lwjgl:3.3.3',
        downloads: {
          artifact: { path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar' }
        }
      },
      {
        name: 'org.lwjgl:lwjgl:3.3.3:natives-windows',
        rules: allowWindows(),
        downloads: {
          artifact: {
            path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar'
          }
        }
      },
      {
        name: 'org.lwjgl:lwjgl:3.3.3:natives-windows-arm64',
        rules: allowWindows(),
        downloads: {
          artifact: {
            path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows-arm64.jar'
          }
        }
      },
      {
        name: 'org.lwjgl:lwjgl:3.3.3:natives-windows-x86',
        rules: allowWindows(),
        downloads: {
          artifact: {
            path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows-x86.jar'
          }
        }
      }
    ]

    const result = await collectLibraries('C:\\fixture', libraries)
    expect(result).toHaveLength(2)
    expect(result.filter((library) => library.native)).toHaveLength(1)
    expect(result.find((library) => library.native)?.relativePath).toContain(
      'natives-windows.jar'
    )
    expect(
      result.some((library) => library.relativePath.includes('arm64'))
    ).toBe(false)
    expect(
      result.some((library) => library.relativePath.includes('windows-x86'))
    ).toBe(false)
  })

  it('splits legacy natives maps into a classpath artifact and one native archive', async () => {
    const libraries: VersionLibrary[] = [
      {
        name: 'org.lwjgl:lwjgl:2.9.4',
        natives: { windows: 'natives-windows' },
        downloads: {
          artifact: { path: 'org/lwjgl/lwjgl/2.9.4/lwjgl-2.9.4.jar' },
          classifiers: {
            'natives-windows': {
              path: 'org/lwjgl/lwjgl/2.9.4/lwjgl-2.9.4-natives-windows.jar'
            }
          }
        }
      }
    ]

    const result = await collectLibraries('C:\\fixture', libraries)
    expect(result).toHaveLength(2)
    expect(result.filter((library) => !library.native)).toHaveLength(1)
    expect(result.filter((library) => library.native)).toHaveLength(1)
    expect(result.find((library) => library.native)?.classifier).toBe(
      'natives-windows'
    )
  })
})

describe('version JSON Java inference', () => {
  it('infers the minimum Java major from Minecraft versions', () => {
    expect(inferJavaMajorForMcVersion('1.21.4')).toBe(21)
    expect(inferJavaMajorForMcVersion('1.20.5')).toBe(21)
    expect(inferJavaMajorForMcVersion('1.20.4')).toBe(17)
    expect(inferJavaMajorForMcVersion('1.18')).toBe(17)
    expect(inferJavaMajorForMcVersion('1.17.1')).toBe(16)
    expect(inferJavaMajorForMcVersion('1.16.5')).toBe(8)
    expect(inferJavaMajorForMcVersion('1.12.2')).toBe(8)
    expect(inferJavaMajorForMcVersion('未知')).toBe(0)
  })

  it('uses an explicit javaVersion from the child JSON', async () => {
    const gameRoot = await temporaryDirectory()
    await writeVersionJson(gameRoot, 'Explicit', {
      id: 'Explicit',
      mainClass: 'net.minecraft.client.main.Main',
      javaVersion: { majorVersion: 21 },
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })

    const resolved = await resolveVersion(gameRoot, 'Explicit')
    expect(resolved.merged.javaMajor).toBe(21)
    expect(resolved.info.javaMajor).toBe(21)
  })

  it('inherits javaVersion from a parent version', async () => {
    const gameRoot = await temporaryDirectory()
    await writeVersionJson(gameRoot, 'Parent', {
      id: 'Parent',
      mainClass: 'net.minecraft.client.main.Main',
      javaVersion: { majorVersion: 17 },
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })
    await writeVersionJson(gameRoot, 'Child', {
      id: 'Child',
      inheritsFrom: 'Parent',
      libraries: [],
      arguments: { game: [], jvm: [] }
    })

    const resolved = await resolveVersion(gameRoot, 'Child')
    expect(resolved.merged.javaMajor).toBe(17)
  })

  it('infers Java from the Minecraft version when javaVersion is missing', async () => {
    const gameRoot = await temporaryDirectory()
    await writeVersionJson(gameRoot, '1.20.1', {
      id: '1.20.1',
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })
    await writeVersionJson(gameRoot, '1.16.5-forge-36.2.0', {
      id: '1.16.5-forge-36.2.0',
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })
    await writeVersionJson(gameRoot, '1.12.2', {
      id: '1.12.2',
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })

    expect((await resolveVersion(gameRoot, '1.20.1')).info.javaMajor).toBe(17)
    expect(
      (await resolveVersion(gameRoot, '1.16.5-forge-36.2.0')).info.javaMajor
    ).toBe(8)
    expect((await resolveVersion(gameRoot, '1.12.2')).info.javaMajor).toBe(8)
  })

  it('infers Java through a parent chain when the parent has no javaVersion', async () => {
    const gameRoot = await temporaryDirectory()
    await writeVersionJson(gameRoot, '1.20.1', {
      id: '1.20.1',
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })
    await writeVersionJson(gameRoot, 'neoforge-21.1.268', {
      id: 'neoforge-21.1.268',
      inheritsFrom: '1.20.1',
      libraries: [],
      arguments: {
        game: [],
        jvm: ['--fml.mcVersion', '1.20.1']
      }
    })

    const resolved = await resolveVersion(gameRoot, 'neoforge-21.1.268')
    expect(resolved.merged.javaMajor).toBe(17)
  })

  it('leaves unknown versions at 0 for the backend recommendation fallback', async () => {
    const gameRoot = await temporaryDirectory()
    await writeVersionJson(gameRoot, 'CustomPack', {
      id: 'CustomPack',
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [{ name: 'example:base:1.0' }],
      arguments: { game: [], jvm: [] }
    })

    expect((await resolveVersion(gameRoot, 'CustomPack')).info.javaMajor).toBe(0)
  })
})

describe('version selection reconciliation', () => {
  const runnable = {
    id: 'A',
    folderName: 'A',
    mcVersion: '1.20.1',
    loader: 'Vanilla' as const,
    type: 'release',
    mainClass: 'net.minecraft.client.main.Main',
    javaMajor: 17,
    gameDir: 'C:\\game',
    isolated: false,
    modCount: 0,
    clientJar: 'C:\\game\\A.jar',
    runnable: true
  }

  it('keeps an existing selection when it still exists', () => {
    expect(reconcileVersionSelection([runnable], 'A')).toBe('A')
  })

  it('selects the first runnable version when the old selection is missing', () => {
    const broken = { ...runnable, id: 'B', folderName: 'B', runnable: false }
    const second = { ...runnable, id: 'C', folderName: 'C' }
    expect(reconcileVersionSelection([broken, second], 'Missing')).toBe('C')
  })

  it('clears the selection when no runnable version exists', () => {
    const broken = { ...runnable, runnable: false }
    expect(reconcileVersionSelection([broken], 'Missing')).toBe('')
  })
})
