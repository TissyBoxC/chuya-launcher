import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
    getPath: () => process.env.TEMP ?? 'C:\\Temp',
    getAppPath: () => process.cwd()
  }
}))

const {
  HttpBackend,
  normalizeAuthSession,
  normalizeBootstrap,
  normalizeStatus
} = await import('../src/main/backend')
const { startYggdrasilConnectLogin } = await import('../src/main/oauth-login')

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.off('error', onError)
      const address = server.address()
      resolve((address as AddressInfo).port)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(0, '127.0.0.1')
  })
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
  })
}

describe('backend payload normalization', () => {
  it('normalizes backend-configured Yggdrasil, registration, server, and launcher values', () => {
    const bootstrap = normalizeBootstrap(
      {
        data: {
          generatedAt: '2026-12-02T00:00:00.000Z',
          app: {
            name: '初芽',
            tagline: '在机械与藤蔓之间',
            gameVersion: '1.21.1',
            loaderVersion: 'NeoForge 21.1.268',
            maintenance: { enabled: false, message: '' }
          },
          server: {
            name: '初芽',
            host: 'mc.chuya.example',
            port: 25566,
            address: 'mc.chuya.example:25566',
            description: '科技冒险',
            autoConnect: false,
            forceExitOnEsc: false,
            allowMultiplayerScreen: true
          },
          auth: {
            mode: 'yggdrasil',
            offlineLoginAllowed: false,
            yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil/',
            skinSiteUrl: 'https://skin.example.com/',
            registrationUrl: 'https://skin.example.com/auth/register',
            forgotPasswordUrl: 'https://skin.example.com/auth/password',
            oauthIssuerUrl: 'https://auth.example.com/',
            oauthClientId: 'launcher-client'
          },
          game: {
            defaultVersion: 'Clark',
            minMemoryMb: 4096,
            maxMemoryMb: 16384,
            recommendedJavaMajor: 21
          },
          announcements: [
            {
              id: 'a1',
              title: '更新',
              body: '内容'.repeat(100),
              category: '版本',
              publishedAt: '2026-12-01T00:00:00.000Z'
            }
          ]
        }
      },
      'https://launcher.example.com'
    )

    expect(bootstrap.source).toBe('remote')
    expect(bootstrap.server.host).toBe('mc.chuya.example')
    expect(bootstrap.server.port).toBe(25566)
    expect(bootstrap.server.displayAddress).toBe('mc.chuya.example:25566')
    expect(bootstrap.auth.yggdrasilBaseUrl).toBe(
      'https://skin.example.com/api/yggdrasil'
    )
    expect(bootstrap.auth.registrationUrl).toContain('/auth/register')
    expect(bootstrap.auth.forgotPasswordUrl).toContain('/auth/password')
    expect(bootstrap.auth.oauthIssuerUrl).toBe('https://auth.example.com')
    expect(bootstrap.auth.oauthClientId).toBe('launcher-client')
    expect(bootstrap.launcher.defaultVersion).toBe('Clark')
    expect(bootstrap.launcher.recommendedJavaMajor).toBe(21)
    expect(bootstrap.server.autoConnect).toBe(false)
    expect(bootstrap.server.forceExitOnEsc).toBe(false)
    expect(bootstrap.server.allowMultiplayerScreen).toBe(true)
    expect(bootstrap.launcher.autoConnect).toBe(false)
    expect(bootstrap.launcher.forceExitOnEsc).toBe(false)
    expect(bootstrap.launcher.allowMultiplayerScreen).toBe(true)
    expect(bootstrap.announcements[0]?.summary.length).toBeLessThanOrEqual(119)
  })

  it('normalizes a complete Yggdrasil session and rejects incomplete credentials', () => {
    const uuid = '0123456789abcdef0123456789abcdef'
    const secondUuid = 'fedcba9876543210fedcba9876543210'
    const session = normalizeAuthSession(
      {
        data: {
          sessionToken: 'launcher-session',
          expiresAt: '2027-01-01T00:00:00.000Z',
          user: { id: 'user-1', uuid, username: 'Aster' },
          minecraft: {
            accessToken: 'minecraft-access',
            clientToken: 'minecraft-client',
            selectedProfile: { id: uuid, name: 'Aster' },
            availableProfiles: [
              { id: uuid, name: 'Aster' },
              { id: secondUuid, name: 'AsterAlt' }
            ]
          }
        }
      },
      'https://launcher.example.com'
    )

    expect(session.sessionToken).toBe('launcher-session')
    expect(session.minecraft.uuid).toBe(uuid)
    expect(session.minecraft.selectedProfile).toEqual({ id: uuid, name: 'Aster' })
    expect(session.minecraft.availableProfiles).toEqual([
      { id: uuid, name: 'Aster' },
      { id: secondUuid, name: 'AsterAlt' }
    ])
    expect(session.user.uuid).toBe(uuid)
    expect(session.user.name).toBe('Aster')
    expect(session.minecraft.username).toBe('Aster')
    expect(() =>
      normalizeAuthSession(
        { data: { sessionToken: 'x', user: { uuid, username: 'Aster' } } },
        'https://launcher.example.com'
      )
    ).toThrow(/不完整/)
  })

  it('falls back to the user UUID when selectedProfile is omitted', () => {
    const uuid = '0123456789abcdef0123456789abcdef'
    const session = normalizeAuthSession(
      {
        data: {
          sessionToken: 'launcher-session',
          user: { id: 'user-1', uuid, username: 'Aster' },
          minecraft: {
            accessToken: 'minecraft-access',
            clientToken: 'minecraft-client'
          }
        }
      },
      'https://launcher.103-79-184-61.sslip.io'
    )
    expect(session.minecraft.selectedProfile).toEqual({ id: uuid, name: 'Aster' })
    expect(session.minecraft.availableProfiles).toEqual([{ id: uuid, name: 'Aster' }])
  })

  it('sends the selected profile id and preserves structured role-selection details', async () => {
    const uuid = '0123456789abcdef0123456789abcdef'
    const fetchMock = vi.fn(
      async (_input: Parameters<typeof fetch>[0], _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: 'MC_PROFILE_SELECTION_REQUIRED',
              message: '请选择角色',
              details: { availableProfiles: [{ id: uuid, name: 'Aster' }] }
            }
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        )
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      const backend = new HttpBackend('https://launcher.103-79-184-61.sslip.io')
      await expect(
        backend.login({
          username: 'sprout@example.com',
          password: 'secret',
          remember: true,
          profileId: uuid
        })
      ).rejects.toMatchObject({
        code: 'MC_PROFILE_SELECTION_REQUIRED',
        details: { availableProfiles: [{ id: uuid, name: 'Aster' }] }
      })
      const request = fetchMock.mock.calls[0]
      expect(request?.[0]).toBe(
        'https://launcher.103-79-184-61.sslip.io/api/v1/auth/login'
      )
      expect(JSON.parse(String((request?.[1] as RequestInit).body))).toMatchObject({
        username: 'sprout@example.com',
        profileId: uuid
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('posts OAuth tokens to the backend OAuth login endpoint', async () => {
    const uuid = '0123456789abcdef0123456789abcdef'
    const fetchMock = vi.fn(
      async (_input: Parameters<typeof fetch>[0], _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              sessionToken: 'oauth-launcher-session',
              expiresAt: '2027-01-01T00:00:00.000Z',
              user: { id: 'oauth-user', uuid, username: 'SproutE2E' },
              minecraft: {
                accessToken: 'minecraft-oauth-access',
                clientToken: 'minecraft-oauth-client',
                selectedProfile: { id: uuid, name: 'SproutE2E' },
                availableProfiles: [{ id: uuid, name: 'SproutE2E' }]
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      const backend = new HttpBackend('https://launcher.103-79-184-61.sslip.io')
      const session = await backend.oauthLogin({
        accessToken: 'oauth-access',
        refreshToken: 'oauth-refresh',
        expiresIn: 259_200
      })

      expect(session.sessionToken).toBe('oauth-launcher-session')
      expect(session.minecraft.selectedProfile).toEqual({
        id: uuid,
        name: 'SproutE2E'
      })
      const request = fetchMock.mock.calls[0]
      expect(request?.[0]).toBe(
        'https://launcher.103-79-184-61.sslip.io/api/v1/auth/oauth-login'
      )
      expect((request?.[1] as RequestInit).method).toBe('POST')
      expect(JSON.parse(String((request?.[1] as RequestInit).body))).toEqual({
        accessToken: 'oauth-access',
        refreshToken: 'oauth-refresh',
        launcherVersion: '0.1.0'
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('surfaces structured OAuth login backend errors', async () => {
    const fetchMock = vi.fn(
      async (_input: Parameters<typeof fetch>[0], _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: 'MC_PROFILE_REQUIRED',
              message: '该皮肤站账号还没有游戏角色。'
            }
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        )
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      const backend = new HttpBackend('https://launcher.103-79-184-61.sslip.io')
      await expect(
        backend.oauthLogin({
          accessToken: 'oauth-access',
          refreshToken: 'oauth-refresh'
        })
      ).rejects.toMatchObject({
        code: 'MC_PROFILE_REQUIRED',
        message: '该皮肤站账号还没有游戏角色。'
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('turns a completed OAuth exchange into an AuthSession for the drag import flow', async () => {
    const uuid = '7f3c9a2e5b8d4c1f9e6a0b7d2c4f8e13'
    let tokenForm: URLSearchParams | null = null
    let oauthBody: Record<string, unknown> | null = null

    const janus = http.createServer((request, response) => {
      if (request.method !== 'POST' || request.url !== '/token') {
        response.writeHead(404).end()
        return
      }
      let body = ''
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8')
      })
      request.on('end', () => {
        tokenForm = new URLSearchParams(body)
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            access_token: 'oauth-access-drag',
            refresh_token: 'oauth-refresh-drag',
            expires_in: 259_200
          })
        )
      })
    })
    const skin = http.createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== '/yggc/userinfo') {
        response.writeHead(404).end()
        return
      }
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          sub: '1',
          nickname: 'SproutE2E',
          selectedProfile: { id: uuid, name: 'SproutE2E' }
        })
      )
    })
    const launcher = http.createServer((request, response) => {
      if (
        request.method !== 'POST' ||
        request.url !== '/api/v1/auth/oauth-login'
      ) {
        response.writeHead(404).end()
        return
      }
      let body = ''
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8')
      })
      request.on('end', () => {
        oauthBody = JSON.parse(body) as Record<string, unknown>
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            ok: true,
            data: {
              sessionToken: 'drag-launcher-session',
              expiresAt: '2027-01-01T00:00:00.000Z',
              user: { id: 'drag-user', uuid, username: 'SproutE2E' },
              minecraft: {
                accessToken: 'drag-minecraft-access',
                clientToken: 'drag-minecraft-client',
                selectedProfile: { id: uuid, name: 'SproutE2E' },
                availableProfiles: [{ id: uuid, name: 'SproutE2E' }]
              }
            }
          })
        )
      })
    })

    const servers = [janus, skin, launcher]
    try {
      const janusPort = await listen(janus)
      const skinPort = await listen(skin)
      const launcherPort = await listen(launcher)
      const originalFetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
          const rawUrl =
            typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.toString()
                : input.url
          const url = new URL(rawUrl)
          if (
            url.port === String(janusPort) ||
            url.port === String(skinPort) ||
            url.port === String(launcherPort)
          ) {
            url.protocol = 'http:'
          }
          return originalFetch(url, init)
        }
      )

      const oauth = await startYggdrasilConnectLogin({
        issuerUrl: `https://127.0.0.1:${janusPort}`,
        clientId: '1',
        skinSiteUrl: `https://127.0.0.1:${skinPort}`,
        timeoutMs: 5_000,
        openExternal: async (authorizationUrl) => {
          const authUrl = new URL(authorizationUrl)
          const callbackUrl = new URL(authUrl.searchParams.get('redirect_uri')!)
          callbackUrl.searchParams.set('code', 'drag-authorization-code')
          callbackUrl.searchParams.set(
            'state',
            authUrl.searchParams.get('state')!
          )
          const callbackResponse = await originalFetch(callbackUrl)
          expect(callbackResponse.status).toBe(200)
          await callbackResponse.text()
        }
      })

      const backend = new HttpBackend(`https://127.0.0.1:${launcherPort}`)
      const session = await backend.oauthLogin({
        accessToken: oauth.accessToken,
        refreshToken: oauth.refreshToken,
        expiresIn: oauth.expiresIn
      })

      expect((tokenForm as URLSearchParams | null)?.get('code')).toBe(
        'drag-authorization-code'
      )
      expect(oauthBody).toMatchObject({
        accessToken: 'oauth-access-drag',
        refreshToken: 'oauth-refresh-drag',
        launcherVersion: '0.1.0'
      })
      expect(session.sessionToken).toBe('drag-launcher-session')
      expect(session.minecraft.selectedProfile).toEqual({
        id: uuid,
        name: 'SproutE2E'
      })
      expect(session.minecraft.availableProfiles).toEqual([
        { id: uuid, name: 'SproutE2E' }
      ])
    } finally {
      vi.unstubAllGlobals()
      await Promise.all(servers.map((server) => closeServer(server)))
    }
  })

  it('normalizes server status from the public API', () => {
    const status = normalizeStatus(
      {
        data: {
          online: true,
          playersOnline: 12,
          playersMax: 80,
          latencyMs: 33,
          versionName: '1.21.1',
          motd: { clean: '初芽' },
          checkedAt: '2026-12-02T00:00:00.000Z'
        }
      },
      {
        host: 'mc.chuya.example',
        port: 25565,
        displayAddress: 'mc.chuya.example',
        gameVersion: '1.21.1',
        loader: 'NeoForge',
        autoConnect: true,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      }
    )
    expect(status.online).toBe(true)
    expect(status.playersOnline).toBe(12)
    expect(status.latencyMs).toBe(33)
    expect(status.motd).toBe('初芽')
  })

  it('uses the managed skin-site password reset path as the fallback', () => {
    const bootstrap = normalizeBootstrap(
      {
        data: {
          app: { name: '初芽' },
          server: { host: 'mc.chuya.example', port: 25565 },
          auth: {},
          game: {}
        }
      },
      'https://launcher.example.com'
    )
    expect(bootstrap.auth.forgotPasswordUrl).toBe(
      'https://chuya.103-79-184-61.sslip.io/auth/forgot'
    )
    expect(bootstrap.auth.oauthIssuerUrl).toBe(
      'https://auth.chuya.103-79-184-61.sslip.io'
    )
    expect(bootstrap.auth.oauthClientId).toBe('1')
  })

  it('allows a remote bootstrap without a server and disables managed auto-connect', () => {
    const bootstrap = normalizeBootstrap(
      {
        data: {
          app: { name: '初芽' },
          auth: { yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil' }
        }
      },
      'https://launcher.example.com'
    )

    expect(bootstrap.server.host).toBe('')
    expect(bootstrap.server.displayAddress).toBe('')
    expect(bootstrap.server.autoConnect).toBe(false)
    expect(bootstrap.server.forceExitOnEsc).toBe(false)
    expect(bootstrap.server.allowMultiplayerScreen).toBe(true)
    expect(bootstrap.launcher.autoConnect).toBe(false)
  })

  it('fails closed when a remote bootstrap supplies a malformed server host', () => {
    expect(() =>
      normalizeBootstrap(
        {
          data: {
            app: { name: '初芽' },
            server: { host: 'not a host/path', port: 25565 },
            auth: { yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil' }
          }
        },
        'https://launcher.example.com'
      )
    ).toThrowError(expect.objectContaining({ code: 'BOOTSTRAP_SERVER_INVALID' }))
  })

  it('rejects loopback, unspecified and private remote server hosts in packaged mode', () => {
    for (const host of ['127.0.0.1', '0.0.0.0', '10.0.0.8', '192.168.1.20', '[::1]']) {
      expect(() =>
        normalizeBootstrap(
          {
            data: {
              app: { name: '初芽' },
              server: { host, port: 25565 },
              auth: { yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil' }
            }
          },
          'https://launcher.example.com',
          { packaged: true }
        )
      ).toThrowError(expect.objectContaining({ code: 'BOOTSTRAP_SERVER_INVALID' }))
    }
  })

  it('keeps the local-development backend flow available outside packaged mode', () => {
    const bootstrap = normalizeBootstrap(
      {
        data: {
          app: { name: '初芽' },
          server: { host: '127.0.0.1', port: 25565, autoConnect: true },
          auth: { yggdrasilBaseUrl: 'http://127.0.0.1:8080/api/yggdrasil' }
        }
      },
      'http://127.0.0.1:8787',
      { packaged: false }
    )
    expect(bootstrap.server.host).toBe('127.0.0.1')
    expect(bootstrap.server.autoConnect).toBe(true)
  })

  it('rejects private or non-HTTPS auth endpoints only in packaged mode', () => {
    const remote = (yggdrasilBaseUrl: string, skinSiteUrl: string) => ({
      data: {
        app: { name: '初芽' },
        server: { host: 'mc.chuya.example', port: 25565 },
        auth: { yggdrasilBaseUrl, skinSiteUrl }
      }
    })

    expect(() =>
      normalizeBootstrap(
        remote('http://127.0.0.1:8080/api/yggdrasil', 'https://skin.example.com'),
        'https://launcher.example.com',
        { packaged: true }
      )
    ).toThrowError(expect.objectContaining({ code: 'BOOTSTRAP_AUTH_INVALID' }))

    expect(() =>
      normalizeBootstrap(
        remote('https://10.0.0.8/api/yggdrasil', 'https://skin.example.com'),
        'https://launcher.example.com',
        { packaged: true }
      )
    ).toThrowError(expect.objectContaining({ code: 'BOOTSTRAP_AUTH_INVALID' }))

    const development = normalizeBootstrap(
      remote('http://127.0.0.1:8080/api/yggdrasil', 'http://127.0.0.1:8080'),
      'https://launcher.example.com',
      { packaged: false }
    )
    expect(development.auth.yggdrasilBaseUrl).toBe(
      'http://127.0.0.1:8080/api/yggdrasil'
    )

    expect(() =>
      normalizeBootstrap(
        {
          data: {
            app: { name: '初芽' },
            server: { host: 'mc.chuya.example', port: 25565 },
            auth: {
              yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
              skinSiteUrl: 'https://skin.example.com',
              oauthIssuerUrl: 'http://127.0.0.1:9000'
            }
          }
        },
        'https://launcher.example.com',
        { packaged: true }
      )
    ).toThrowError(expect.objectContaining({ code: 'BOOTSTRAP_AUTH_INVALID' }))
  })

  it('rejects URL parser normalization bypasses in packaged auth links', () => {
    const payload = (registrationUrl: string, forgotPasswordUrl: string) => ({
      data: {
        app: { name: '初芽' },
        server: { host: 'mc.chuya.example', port: 25565 },
        auth: {
          yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
          skinSiteUrl: 'https://skin.example.com',
          registrationUrl,
          forgotPasswordUrl
        }
      }
    })

    for (const registrationUrl of [
      'https:\\127.0.0.1:8080/auth/register',
      'https:/127.0.0.1:8080/auth/register'
    ]) {
      expect(
        () =>
          normalizeBootstrap(
            payload(registrationUrl, 'https://skin.example.com/auth/forgot'),
            'https://launcher.example.com',
            { packaged: true }
          ),
        registrationUrl
      ).toThrowError(
        expect.objectContaining({ code: 'BOOTSTRAP_AUTH_INVALID' })
      )
    }

    for (const forgotPasswordUrl of [
      'https:\\10.0.0.8\\auth\\forgot',
      'https:/10.0.0.8/auth/forgot',
      '//10.0.0.8/auth/forgot'
    ]) {
      expect(
        () =>
          normalizeBootstrap(
            payload('https://skin.example.com/auth/register', forgotPasswordUrl),
            'https://launcher.example.com',
            { packaged: true }
          ),
        forgotPasswordUrl
      ).toThrowError(
        expect.objectContaining({ code: 'BOOTSTRAP_AUTH_INVALID' })
      )
    }
  })
})
