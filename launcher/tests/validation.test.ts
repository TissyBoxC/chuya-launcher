import { describe, expect, it } from 'vitest'
import {
  assertLaunchMemoryMb,
  assertSafeVersionId,
  assertServerEndpoint,
  isSafeVersionId,
  normalizeServerHost,
  normalizeServerPort
} from '../src/main/validation'

describe('launch input validation', () => {
  it('rejects non-finite memory and out-of-range values', () => {
    expect(() => assertLaunchMemoryMb(Number.NaN)).toThrow(/有限数字/)
    expect(() => assertLaunchMemoryMb(Number.POSITIVE_INFINITY)).toThrow(/有限数字/)
    expect(() => assertLaunchMemoryMb(512)).toThrow(/内存分配/)
    expect(assertLaunchMemoryMb(8192)).toBe(8192)
  })

  it('rejects path traversal and unsafe version identifiers', () => {
    for (const value of ['../evil', '..\\evil', '/absolute', 'C:\\evil', '.', '..', '']) {
      expect(isSafeVersionId(value)).toBe(false)
      expect(() => assertSafeVersionId(value)).toThrow(/版本标识无效/)
    }
    expect(isSafeVersionId('Clark')).toBe(true)
    expect(assertSafeVersionId('Clark 1.21.1')).toBe('Clark 1.21.1')
  })

  it('normalizes valid hosts and rejects invalid servers', () => {
    expect(normalizeServerHost(' mc.chuya.example. ', '')).toBe('mc.chuya.example')
    expect(normalizeServerHost('[::1]', '')).toBe('::1')
    expect(normalizeServerHost('https://evil.example/', 'fallback')).toBe('fallback')
    expect(normalizeServerHost('bad host', 'fallback')).toBe('fallback')
    expect(normalizeServerPort('25565', 1)).toBe(25565)
    expect(normalizeServerPort('70000', 25565)).toBe(25565)
    expect(assertServerEndpoint('mc.chuya.example', 25565)).toEqual({
      host: 'mc.chuya.example',
      port: 25565
    })
    expect(() => assertServerEndpoint('https://evil.example', 25565)).toThrow(
      /服务器地址无效/
    )
    expect(() => assertServerEndpoint('mc.chuya.example', 0)).toThrow(
      /服务器端口/
    )
  })
})
