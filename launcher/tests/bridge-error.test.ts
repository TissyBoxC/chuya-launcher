import { describe, expect, it } from 'vitest'
import {
  BRIDGE_ERROR_PREFIX,
  decodeBridgeError,
  encodeBridgeError
} from '../src/shared/bridge-error'

describe('bridge error codec', () => {
  it('round-trips code, message and details through Error.message', () => {
    const encoded = encodeBridgeError({
      code: 'MC_PROFILE_REQUIRED',
      message: '该皮肤站账号尚未创建 Minecraft 角色，请先在皮肤站创建角色后再登录。',
      details: { profiles: [] }
    })

    // Electron's contextBridge only preserves `message`, so mirror that
    // boundary by rebuilding a plain Error before decoding.
    const crossingBoundary = new Error(encoded)
    const decoded = decodeBridgeError(crossingBoundary)

    expect(decoded).not.toBeNull()
    expect(decoded?.code).toBe('MC_PROFILE_REQUIRED')
    expect(decoded?.message).toContain('尚未创建 Minecraft 角色')
    expect(decoded?.details).toEqual({ profiles: [] })
  })

  it('encodes the prefix so malformed messages are not mistaken for bridge errors', () => {
    const encoded = encodeBridgeError({ code: 'AUTH_FAILED', message: '失败' })
    expect(encoded.startsWith(BRIDGE_ERROR_PREFIX)).toBe(true)
    expect(encoded).not.toContain('\n')
  })

  it('returns null for plain errors', () => {
    expect(decodeBridgeError(new Error('boom'))).toBeNull()
  })

  it('returns null for non-error values', () => {
    expect(decodeBridgeError(null)).toBeNull()
    expect(decodeBridgeError(undefined)).toBeNull()
    expect(decodeBridgeError('boom')).toBeNull()
    expect(decodeBridgeError({ code: 'MC_PROFILE_REQUIRED' })).toBeNull()
  })

  it('returns null for a corrupted encoded payload', () => {
    expect(
      decodeBridgeError(new Error(`${BRIDGE_ERROR_PREFIX}not-json`))
    ).toBeNull()
    expect(
      decodeBridgeError(
        new Error(`${BRIDGE_ERROR_PREFIX}%7B%22code%22%3A1%7D`)
      )
    ).toBeNull()
  })

  it('preserves details through unicode-heavy messages', () => {
    const encoded = encodeBridgeError({
      code: 'MC_PROFILE_SELECTION_REQUIRED',
      message: '请选择要使用的游戏角色',
      details: [
        { id: 'a', name: '初芽一号' },
        { id: 'b', name: 'Sprout' }
      ]
    })
    const decoded = decodeBridgeError(new Error(encoded))
    expect(decoded?.details).toEqual([
      { id: 'a', name: '初芽一号' },
      { id: 'b', name: 'Sprout' }
    ])
  })
})
