import { describe, expect, it } from 'vitest'
import { formatBackendLabel, getLoginSurface } from '../src/shared/login-surface'

const fallbackBootstrap = {
  source: 'fallback' as const,
  server: {
    host: '127.0.0.1',
    displayAddress: '127.0.0.1:25565',
    gameVersion: '1.21.1',
    loaderVersion: 'NeoForge 21.1.268'
  }
}

const remoteBootstrap = {
  source: 'remote' as const,
  server: {
    host: '103.79.184.61',
    displayAddress: '103.79.184.61:25565',
    gameVersion: '1.21.1',
    loaderVersion: 'NeoForge 21.1.268'
  }
}

describe('login surface display policy', () => {
  it('never exposes fallback loopback server or backend addresses', () => {
    const surface = getLoginSurface(fallbackBootstrap, 'http://127.0.0.1:8787')
    const serialized = JSON.stringify(surface)

    expect(surface.source).toBe('fallback')
    expect(surface.serverAddress).toBe('认证中心未连接')
    expect(surface.telemetrySub).toBe('服务器信息将在认证后同步')
    expect(surface.showStatus).toBe(false)
    expect(surface.backendLabel).toBe('本地开发模式')
    expect(serialized).not.toMatch(/127\.0\.0\.1|localhost/i)
  })

  it('hides status and server metadata until a remote bootstrap is available', () => {
    const surface = getLoginSurface(undefined, 'https://launcher.103-79-184-61.sslip.io')
    expect(surface.source).toBe('empty')
    expect(surface.serverAddress).toBe('认证中心未连接')
    expect(surface.showStatus).toBe(false)
    expect(surface.backendLabel).toBe('https://launcher.103-79-184-61.sslip.io')
  })

  it('shows the configured remote server and status only for a non-loopback remote bootstrap', () => {
    const surface = getLoginSurface(remoteBootstrap, 'https://launcher.103-79-184-61.sslip.io')
    expect(surface.source).toBe('remote')
    expect(surface.serverAddress).toBe('103.79.184.61:25565')
    expect(surface.showStatus).toBe(true)
    expect(surface.backendLabel).toBe('https://launcher.103-79-184-61.sslip.io')
  })

  it('sanitizes a remote bootstrap that tries to point at loopback', () => {
    const surface = getLoginSurface(
      {
        source: 'remote',
        server: {
          ...remoteBootstrap.server,
          host: 'localhost',
          displayAddress: 'localhost:25565'
        }
      },
      'https://launcher.103-79-184-61.sslip.io'
    )
    expect(surface.serverAddress).toBe('未配置服务器')
    expect(surface.showStatus).toBe(false)
    expect(JSON.stringify(surface)).not.toMatch(/127\.0\.0\.1|localhost/i)
  })

  it('masks every alternate loopback address spelling from a remote bootstrap', () => {
    const cases: Array<[string, string]> = [
      ['::', ':::25565'],
      ['[::1]', '[::1]:25565'],
      ['0:0:0:0:0:0:0:1', '[0:0:0:0:0:0:0:1]:25565'],
      ['[::ffff:127.0.0.1]', '[::ffff:127.0.0.1]:25565'],
      ['::ffff:7f00:1', '[::ffff:7f00:1]:25565'],
      ['0:0:0:0:0:ffff:127.0.0.1', '[0:0:0:0:0:ffff:127.0.0.1]:25565'],
      ['2130706433', '2130706433:25565'],
      ['0x7f000001', '0x7f000001:25565'],
      ['0177.0.0.1', '0177.0.0.1:25565'],
      ['localhost.', 'localhost.:25565'],
      ['MC.LOCALHOST', 'MC.LOCALHOST:25565'],
      ['0.0.0.0', '0.0.0.0:25565']
    ]
    for (const [host, displayAddress] of cases) {
      const surface = getLoginSurface(
        {
          source: 'remote',
          server: {
            host,
            displayAddress,
            gameVersion: '1.21.1',
            loaderVersion: 'NeoForge 21.1.268'
          }
        },
        'https://launcher.103-79-184-61.sslip.io'
      )
      expect(surface.serverAddress, displayAddress).toBe('未配置服务器')
      expect(surface.showStatus, displayAddress).toBe(false)
      expect(JSON.stringify(surface)).not.toContain(displayAddress)
    }
  })

  it('masks substituted addresses even when only displayAddress is hostile', () => {
    const surface = getLoginSurface(
      {
        source: 'remote',
        server: {
          displayAddress: '[::ffff:7f00:1]:25565'
        }
      },
        'https://launcher.103-79-184-61.sslip.io'
    )
    expect(surface.serverAddress).toBe('未配置服务器')
    expect(surface.showStatus).toBe(false)
  })

  it('labels every locally reachable backend spelling as local development', () => {
    for (const backend of [
      'http://127.0.0.1:8787',
      'http://localhost.:8787',
      'http://[::1]:8787',
      'http://[::ffff:127.0.0.1]:8787',
      'http://2130706433:8787',
      'http://0.0.0.0:8787',
      'http://[::]:8787'
    ]) {
      expect(formatBackendLabel(backend), backend).toBe('本地开发模式')
    }
    expect(formatBackendLabel('https://launcher.103-79-184-61.sslip.io')).toBe(
      'https://launcher.103-79-184-61.sslip.io'
    )
  })
})
