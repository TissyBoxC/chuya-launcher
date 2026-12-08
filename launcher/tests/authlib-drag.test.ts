import { describe, expect, it } from 'vitest'
import {
  AUTHLIB_DRAG_PREFIX,
  AuthlibDragError,
  normalizeYggdrasilServerUrl,
  parseAuthlibDragPayload,
  validateYggdrasilImport
} from '../src/shared/authlib-drag'

const YGGDRASIL = 'https://chuya.103-79-184-61.sslip.io/api/yggdrasil'
const policy = {
  yggdrasilBaseUrl: YGGDRASIL,
  skinSiteUrl: 'https://chuya.103-79-184-61.sslip.io'
}

describe('authlib-injector drag payload', () => {
  it('parses the URL-encoded Blessing Skin button payload', () => {
    const payload = `${AUTHLIB_DRAG_PREFIX}${encodeURIComponent(YGGDRASIL)}`
    expect(parseAuthlibDragPayload(`  ${payload}\n`)).toBe(YGGDRASIL)
  })

  it('parses a raw URL payload for compatibility', () => {
    expect(parseAuthlibDragPayload(`${AUTHLIB_DRAG_PREFIX}${YGGDRASIL}`)).toBe(
      YGGDRASIL
    )
  })

  it('normalizes a trailing slash without changing the server path', () => {
    expect(normalizeYggdrasilServerUrl(`${YGGDRASIL}///`)).toBe(YGGDRASIL)
  })

  it('rejects non-HTTPS, credentialed, and decorated URLs', () => {
    for (const value of [
      'http://chuya.103-79-184-61.sslip.io/api/yggdrasil',
      'https://user:pass@chuya.103-79-184-61.sslip.io/api/yggdrasil',
      `${YGGDRASIL}?x=1`,
      `${YGGDRASIL}#fragment`
    ]) {
      expect(() => normalizeYggdrasilServerUrl(value), value).toThrow(
        AuthlibDragError
      )
    }
  })

  it('rejects clipboard text that is not an authlib button', () => {
    expect(() => parseAuthlibDragPayload('https://chuya.103-79-184-61.sslip.io/api/yggdrasil')).toThrow(
      expect.objectContaining({ code: 'AUTHLIB_PAYLOAD_UNSUPPORTED' })
    )
  })

  it('accepts the exact configured Yggdrasil URL', () => {
    expect(validateYggdrasilImport(YGGDRASIL, policy)).toEqual({
      yggdrasilBaseUrl: YGGDRASIL,
      alreadyConfigured: true
    })
  })

  it('accepts the same skin-site origin at /api/yggdrasil', () => {
    expect(
      validateYggdrasilImport(
        'https://chuya.103-79-184-61.sslip.io/api/yggdrasil/',
        {
          yggdrasilBaseUrl: 'https://another.example.com/api/yggdrasil',
          skinSiteUrl: 'https://chuya.103-79-184-61.sslip.io'
        }
      )
    ).toEqual({
      yggdrasilBaseUrl: YGGDRASIL,
      alreadyConfigured: false
    })
  })

  it('rejects a different host even when it looks like an auth server', () => {
    expect(() =>
      validateYggdrasilImport('https://evil.example.com/api/yggdrasil', policy)
    ).toThrow(expect.objectContaining({ code: 'AUTHLIB_SERVER_MISMATCH' }))
  })

  it('rejects a same-origin path that is not /api/yggdrasil', () => {
    expect(() =>
      validateYggdrasilImport(
        'https://chuya.103-79-184-61.sslip.io/api/other',
        policy
      )
    ).toThrow(expect.objectContaining({ code: 'AUTHLIB_SERVER_MISMATCH' }))
  })
})
