import { describe, expect, it } from 'vitest'
import { buildContentSecurityPolicy } from '../src/main/csp'

describe('renderer content security policy', () => {
  it('never allows localhost or websocket connections in production', () => {
    const policy = buildContentSecurityPolicy(false)
    expect(policy).toContain("connect-src 'self'")
    expect(policy).not.toMatch(/localhost/i)
    expect(policy).not.toContain('ws:')
    expect(policy).not.toContain("'unsafe-eval'")
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("base-uri 'none'")
    expect(policy).toContain("form-action 'none'")
    expect(policy).toContain("frame-src 'none'")
  })

  it('keeps Vite HMR reachable in development only', () => {
    const policy = buildContentSecurityPolicy(true)
    expect(policy).toContain('ws://localhost:*')
    expect(policy).toContain('ws://127.0.0.1:*')
    expect(policy).toContain('http://localhost:*')
    expect(policy).toContain("script-src 'self' 'unsafe-inline'")
  })
})

