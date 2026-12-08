import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isManagedGameRoot } from '../src/main/game-root-policy'

const userRoot =
  'C:\\Users\\Aster\\AppData\\Roaming\\ChuyaLauncher\\game\\.minecraft'
const bundledRoot =
  'C:\\Program Files\\ChuyaLauncher\\resources\\game\\.minecraft'

describe('managed game root policy', () => {
  it('accepts the managed user game root', () => {
    expect(isManagedGameRoot(userRoot, userRoot, bundledRoot, 'win32')).toBe(
      true
    )
  })

  it('accepts the managed bundled resources game root', () => {
    expect(
      isManagedGameRoot(bundledRoot, userRoot, bundledRoot, 'win32')
    ).toBe(true)
  })

  it('rejects an arbitrary directory', () => {
    expect(
      isManagedGameRoot(
        'D:\\Downloads\\fake-Clark\\.minecraft',
        userRoot,
        bundledRoot,
        'win32'
      )
    ).toBe(false)
  })

  it('accepts Windows case, separator and trailing-separator variants', () => {
    expect(
      isManagedGameRoot(userRoot.toUpperCase(), userRoot, bundledRoot, 'win32')
    ).toBe(true)
    expect(
      isManagedGameRoot(
        userRoot.replace(/\\/g, '/'),
        userRoot,
        bundledRoot,
        'win32'
      )
    ).toBe(true)
    expect(
      isManagedGameRoot(`${bundledRoot}\\`, userRoot, bundledRoot, 'win32')
    ).toBe(true)
  })

  it('accepts Windows .. variants that resolve back to a managed root', () => {
    const userParentVariant = path.win32.join(userRoot, '..', '.minecraft')
    const bundledParentVariant = path.win32.join(
      bundledRoot,
      'versions',
      '..'
    )
    expect(
      isManagedGameRoot(userParentVariant, userRoot, bundledRoot, 'win32')
    ).toBe(true)
    expect(
      isManagedGameRoot(bundledParentVariant, userRoot, bundledRoot, 'win32')
    ).toBe(true)
  })

  it('remains case-sensitive on non-Windows platforms', () => {
    expect(
      isManagedGameRoot(
        '/home/aster/game/.minecraft',
        '/home/Aster/game/.minecraft',
        '/opt/chuya/resources/game/.minecraft',
        'linux'
      )
    ).toBe(false)
  })
})
