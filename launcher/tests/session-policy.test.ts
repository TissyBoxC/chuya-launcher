import { describe, expect, it } from 'vitest'
import { isInvalidSessionError } from '../src/main/session-policy'

describe('session refresh policy', () => {
  it('clears only invalid or revoked sessions', () => {
    for (const code of [
      'HTTP_401',
      'HTTP_403',
      'MC_AUTH_EXPIRED',
      'MC_AUTH_INVALID_CREDENTIALS',
      'ACCOUNT_BANNED',
      'SESSION_CORRUPTED'
    ]) {
      expect(isInvalidSessionError({ code })).toBe(true)
    }
  })

  it('keeps saved sessions through network and server failures', () => {
    for (const code of [
      'BACKEND_UNREACHABLE',
      'HTTP_429',
      'HTTP_500',
      'HTTP_503',
      'SKIN_SITE_TIMEOUT',
      'SKIN_SITE_UNAVAILABLE',
      'AUTH_CONFIG_INVALID'
    ]) {
      expect(isInvalidSessionError({ code })).toBe(false)
    }
  })
})
