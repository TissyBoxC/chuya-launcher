import os from 'node:os'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir()
  }
}))

import { redact } from '../src/main/logger'

describe('log redaction', () => {
  it('redacts quoted JSON secrets without touching surrounding structure', () => {
    const input = JSON.stringify({
      accessToken: 'AAAA-secret',
      refreshToken: 'BBBB-secret',
      sessionToken: 'CCCC-secret',
      clientToken: 'DDDD-secret',
      password: 'EEEE-secret',
      username: 'ChuyaPlayer'
    })
    const output = redact(input)
    for (const secret of ['AAAA-secret', 'BBBB-secret', 'CCCC-secret', 'DDDD-secret', 'EEEE-secret']) {
      expect(output).not.toContain(secret)
    }
    expect(output).toContain('"username":"ChuyaPlayer"')
    expect(output).toContain('"accessToken":"[REDACTED]"')
    expect(JSON.parse(output)).toEqual({
      accessToken: '[REDACTED]',
      refreshToken: '[REDACTED]',
      sessionToken: '[REDACTED]',
      clientToken: '[REDACTED]',
      password: '[REDACTED]',
      username: 'ChuyaPlayer'
    })
  })

  it('redacts nested objects, arrays, snake_case and kebab-case keys', () => {
    const input = [
      'login response:',
      JSON.stringify({
        data: {
          accounts: [
            { access_token: 'nested-access', refresh_token: 'nested-refresh' },
            { 'client-token': 'nested-client', client_secret: 'nested-secret' }
          ]
        },
        meta: { password: 'nested-password', ok: true }
      })
    ].join('\n')
    const output = redact(input)
    for (const secret of [
      'nested-access',
      'nested-refresh',
      'nested-client',
      'nested-secret',
      'nested-password'
    ]) {
      expect(output).not.toContain(secret)
    }
    expect(output).toContain('login response:')
    expect(output).toContain('"ok":true')
  })

  it('handles escaped quotes and backslashes inside a quoted secret', () => {
    const input = String.raw`{"password":"a\\\"b\\\\c","note":"visible"}`
    const output = redact(input)
    expect(output).not.toContain('a\\\\\\"b')
    expect(output).not.toContain('secret')
    expect(output).toBe('{"password":"[REDACTED]","note":"visible"}')
  })

  it('handles single-quoted keys and values', () => {
    const output = redact("password: 'single-secret' AND accessToken='single-token'")
    expect(output).not.toContain('single-secret')
    expect(output).not.toContain('single-token')
    expect(output).toContain("password: '[REDACTED]'")
    expect(output).toContain("accessToken='[REDACTED]'")
  })

  it('redacts query parameters and equals-separated values', () => {
    const input =
      'GET /api?accessToken=query-secret&refreshToken=query-refresh&username=Chuya HTTP/1.1'
    const output = redact(input)
    expect(output).not.toContain('query-secret')
    expect(output).not.toContain('query-refresh')
    expect(output).toContain('accessToken=[REDACTED]')
    expect(output).toContain('refreshToken=[REDACTED]')
    expect(output).toContain('username=Chuya')
  })

  it('redacts Authorization Bearer headers in raw and quoted forms', () => {
    const raw = redact('Authorization: Bearer header-secret')
    expect(raw).not.toContain('header-secret')
    expect(raw).toContain('Authorization: Bearer [REDACTED]')

    const quoted = redact('{"Authorization":"Bearer json-secret"}')
    expect(quoted).not.toContain('json-secret')
    expect(quoted).toBe('{"Authorization":"Bearer [REDACTED]"}')
  })

  it('redacts command-line token and password arguments', () => {
    const input =
      'java -jar client.jar --accessToken cli-access --clientToken cli-client --password cli-password'
    const output = redact(input)
    for (const secret of ['cli-access', 'cli-client', 'cli-password']) {
      expect(output).not.toContain(secret)
    }
    expect(output).toContain('--accessToken [REDACTED]')
    expect(output).toContain('--clientToken [REDACTED]')
    expect(output).toContain('--password [REDACTED]')
  })

  it('does not redact lookalike keys or ordinary values', () => {
    const input = JSON.stringify({
      accessTokenExpiresAt: '2026-12-03T00:00:00Z',
      tokenizer: 'bert',
      secretary: 'visible',
      prompt: 'visible'
    })
    expect(redact(input)).toBe(input)
  })

  it('is idempotent and safe for multi-line arbitrary text', () => {
    const input = 'first\n{"password":"secret-one"}\nlast accessToken=secret-two\n'
    const once = redact(input)
    expect(redact(once)).toBe(once)
    expect(once).not.toContain('secret-one')
    expect(once).not.toContain('secret-two')
  })
})

