import { describe, expect, it, vi } from 'vitest'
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
  nativeClassifierMatches
} = await import('../src/main/versions')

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
