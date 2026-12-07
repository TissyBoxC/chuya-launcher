import { describe, expect, it } from 'vitest'
import { is64BitJavaArchitecture } from '../src/shared/java-arch'

describe('Java architecture policy', () => {
  it('accepts the 64-bit architectures reported by common Windows JVMs', () => {
    for (const architecture of ['amd64', 'AMD64', 'x86_64', 'x64', 'aarch64', 'arm64']) {
      expect(is64BitJavaArchitecture(architecture)).toBe(true)
    }
  })

  it('rejects 32-bit and unknown architectures', () => {
    for (const architecture of ['x86', 'i386', 'i686', '', null, undefined, 'unknown']) {
      expect(is64BitJavaArchitecture(architecture)).toBe(false)
    }
  })
})
