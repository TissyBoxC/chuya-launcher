import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { JavaInstall, VersionInfo } from '../src/shared/types'

vi.mock('electron', () => ({
  app: {
    getPath: () => process.env.TEMP ?? 'C:\\Temp'
  }
}))

const {
  chooseBestJava,
  isJavaUsableForVersion,
  resolveJavaForVersion,
  requiredJavaMajorForVersion
} = await import('../src/main/java')

function javaInstall(
  major: number,
  architecture = 'x86_64',
  javaPath = `C:\\Java\\${major}\\bin\\java.exe`
): JavaInstall {
  return {
    path: javaPath,
    version: `${major}.0.0`,
    major,
    architecture,
    source: 'test'
  }
}

function versionInfo(javaMajor: number, mcVersion = '1.20.1'): VersionInfo {
  return {
    id: 'Test',
    folderName: 'Test',
    mcVersion,
    loader: 'Fabric',
    type: 'release',
    mainClass: 'net.minecraft.client.main.Main',
    javaMajor,
    gameDir: 'C:\\game',
    isolated: false,
    modCount: 0,
    clientJar: 'C:\\game\\Test.jar',
    runnable: true
  }
}

describe('version-aware Java selection', () => {
  it('uses the version JSON requirement when present', () => {
    expect(requiredJavaMajorForVersion(versionInfo(17), 21)).toBe(17)
    expect(requiredJavaMajorForVersion(versionInfo(8), 21)).toBe(8)
  })

  it('falls back to the backend recommendation when the version has no requirement', () => {
    expect(requiredJavaMajorForVersion(versionInfo(0), 21)).toBe(17)
    expect(requiredJavaMajorForVersion(versionInfo(0, '未知'), 21)).toBe(21)
    expect(requiredJavaMajorForVersion(null, 0)).toBe(8)
  })

  it('infers Java from mcVersion when javaVersion.majorVersion is missing', () => {
    expect(requiredJavaMajorForVersion(versionInfo(0, '1.12.2'), 21)).toBe(8)
    expect(requiredJavaMajorForVersion(versionInfo(0, '1.16.5'), 21)).toBe(8)
    expect(requiredJavaMajorForVersion(versionInfo(0, '1.17.1'), 21)).toBe(16)
    expect(requiredJavaMajorForVersion(versionInfo(0, '1.18.2'), 21)).toBe(17)
    expect(requiredJavaMajorForVersion(versionInfo(0, '1.20.5'), 21)).toBe(21)
    expect(requiredJavaMajorForVersion(versionInfo(0, '1.21.1'), 21)).toBe(21)
  })

  it('prefers the exact required major', () => {
    const selected = chooseBestJava(
      [javaInstall(21), javaInstall(17), javaInstall(8)],
      17
    )
    expect(selected?.major).toBe(17)
  })

  it('prefers the smallest newer major when the exact major is unavailable', () => {
    const selected = chooseBestJava(
      [javaInstall(8), javaInstall(21), javaInstall(17)],
      11
    )
    expect(selected?.major).toBe(17)
  })

  it('prefers a 64-bit runtime over an exact 32-bit runtime', () => {
    const selected = chooseBestJava(
      [javaInstall(17, 'x86'), javaInstall(21, 'x86_64')],
      17
    )
    expect(selected?.major).toBe(21)
  })

  it('rejects Java that is older than the selected version requirement', () => {
    expect(isJavaUsableForVersion(javaInstall(8), 17)).toBe(false)
    expect(isJavaUsableForVersion(javaInstall(17), 17)).toBe(true)
    expect(isJavaUsableForVersion(javaInstall(21), 17)).toBe(true)
  })

  it('keeps a configured Java that satisfies the requirement', () => {
    const configured = javaInstall(21)
    const selection = resolveJavaForVersion(
      [javaInstall(17), configured],
      configured,
      17,
      'win32'
    )
    expect(selection.selected?.path).toBe(configured.path)
    expect(selection.replacement).toBeNull()
    expect(selection.error).toBeNull()
  })

  it('auto-switches from a too-old configured Java to a usable replacement', () => {
    const configured = javaInstall(8)
    const selection = resolveJavaForVersion(
      [configured, javaInstall(17), javaInstall(21)],
      configured,
      17,
      'win32'
    )
    expect(selection.selected?.major).toBe(17)
    expect(selection.replacement?.path).toBe(selection.selected?.path)
    expect(selection.error).toBeNull()
  })

  it('reports JAVA_NOT_FOUND when no usable Java exists', () => {
    expect(
      resolveJavaForVersion([], null, 17, 'win32')
    ).toMatchObject({
      selected: null,
      replacement: null,
      error: 'JAVA_NOT_FOUND'
    })
    expect(
      resolveJavaForVersion([javaInstall(8)], null, 17, 'win32')
    ).toMatchObject({ error: 'JAVA_NOT_FOUND' })
  })

  it('reports JAVA_TOO_OLD when the configured Java is too old and no replacement exists', () => {
    expect(
      resolveJavaForVersion([], javaInstall(8), 17, 'win32')
    ).toMatchObject({
      selected: null,
      replacement: null,
      error: 'JAVA_TOO_OLD'
    })
  })

  it('reports JAVA_ARCH_UNSUPPORTED for a 32-bit only selection', () => {
    expect(
      resolveJavaForVersion([javaInstall(17, 'x86')], null, 17, 'win32')
    ).toMatchObject({
      selected: null,
      replacement: null,
      error: 'JAVA_ARCH_UNSUPPORTED'
    })
    expect(
      resolveJavaForVersion(
        [javaInstall(17, 'x86')],
        javaInstall(17, 'x86'),
        17,
        'win32'
      )
    ).toMatchObject({ error: 'JAVA_ARCH_UNSUPPORTED' })
  })

  it('uses the backend recommendation when javaMajor is missing and mcVersion is unknown', () => {
    const selection = resolveJavaForVersion(
      [javaInstall(17), javaInstall(21)],
      null,
      requiredJavaMajorForVersion(versionInfo(0, '未知'), 21),
      'win32'
    )
    expect(selection.selected?.major).toBe(21)
  })

  it('wires the pure decision into persistence in ensureLaunchJava', () => {
    const mainSource = readFileSync(
      new URL('../src/main/index.ts', import.meta.url),
      'utf8'
    )
    expect(mainSource).toContain('resolveJavaForVersion(')
    expect(mainSource).toContain('settingsStore.update({')
    expect(mainSource).toContain('javaPath: selectedJava.path')
    const ensureStart = mainSource.indexOf(
      'async function ensureLaunchJava(version: VersionInfo)'
    )
    const ensureEnd = mainSource.indexOf(
      'async function openAuthBrowser(',
      ensureStart
    )
    const ensureSource = mainSource.slice(ensureStart, ensureEnd)
    expect(ensureSource).toContain(
      'currentSettings = await settingsStore.update({'
    )
    expect(ensureSource).toContain('javaPath: selectedJava.path')
    expect(ensureSource).toContain('resolveJavaForVersion(')
    expect(ensureSource).toContain('!configuredJava')
    expect(mainSource).toContain("'JAVA_TOO_OLD'")
    expect(mainSource).toContain("'JAVA_ARCH_UNSUPPORTED'")
    expect(mainSource).toContain("'JAVA_NOT_FOUND'")
  })
})
