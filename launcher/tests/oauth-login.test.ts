import http from 'node:http'
import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  YGGDRASIL_CONNECT_SCOPE,
  buildAuthorizationUrl,
  buildPkcePair,
  mapOAuthCallbackError,
  startYggdrasilConnectLogin
} from '../src/main/oauth-login'

const servers: http.Server[] = []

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

afterEach(async () => {
  vi.unstubAllGlobals()
  await Promise.all(servers.splice(0).map((server) => closeServer(server)))
})

describe('Yggdrasil Connect OAuth login', () => {
  it('builds a valid S256 PKCE pair', () => {
    const pair = buildPkcePair()
    expect(pair.verifier).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/)
    expect(pair.verifier).toHaveLength(64)
    expect(pair.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(pair.challenge).toBe(
      createHash('sha256').update(pair.verifier).digest('base64url')
    )
  })

  it('builds the authorization URL with the verified Yggdrasil Connect scope', () => {
    const url = new URL(
      buildAuthorizationUrl({
        issuerUrl: 'https://auth.example.com/',
        clientId: '1',
        redirectUri: 'http://127.0.0.1:45678/yggc/launcher',
        state: 'state-value',
        codeChallenge: 'challenge-value'
      })
    )

    expect(url.origin).toBe('https://auth.example.com')
    expect(url.pathname).toBe('/auth')
    expect(url.searchParams.get('client_id')).toBe('1')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('scope')).toBe(YGGDRASIL_CONNECT_SCOPE)
    expect(url.searchParams.get('scope')).not.toContain('Yggdrasil.PlayerProfiles.Read')
    expect(url.searchParams.get('scope')).not.toContain('email')
    expect(url.searchParams.get('redirect_uri')).toBe(
      'http://127.0.0.1:45678/yggc/launcher'
    )
    expect(url.searchParams.get('state')).toBe('state-value')
    expect(url.searchParams.get('code_challenge')).toBe('challenge-value')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('prompt')).toBe('consent')
  })

  it('rejects a callback whose state does not match', async () => {
    await expect(
      startYggdrasilConnectLogin({
        issuerUrl: 'https://issuer.example.com',
        clientId: '1',
        skinSiteUrl: 'https://skin.example.com',
        timeoutMs: 5_000,
        openExternal: async (authorizationUrl) => {
          const authUrl = new URL(authorizationUrl)
          const redirectUri = authUrl.searchParams.get('redirect_uri')
          expect(redirectUri).toBeTruthy()
          const callbackUrl = new URL(redirectUri!)
          callbackUrl.searchParams.set('code', 'test-code')
          callbackUrl.searchParams.set('state', 'not-the-state')
          const response = await fetch(callbackUrl)
          expect(response.status).toBe(400)
        }
      })
    ).rejects.toMatchObject({ code: 'OAUTH_STATE_MISMATCH' })
  })

  it('maps a no-profile callback to MC_PROFILE_REQUIRED', () => {
    expect(
      mapOAuthCallbackError('access_denied', 'no_available_profiles')
    ).toMatchObject({
      code: 'MC_PROFILE_REQUIRED',
      message:
        '该皮肤站账号还没有游戏角色。请先在皮肤站创建角色，再回来重新检测。'
    })
    expect(
      mapOAuthCallbackError('access_denied', 'MC_PROFILE_REQUIRED')
    ).toMatchObject({ code: 'MC_PROFILE_REQUIRED' })
  })

  it('maps a user cancellation to AUTH_CANCELLED', () => {
    expect(mapOAuthCallbackError('access_denied', null)).toMatchObject({
      code: 'AUTH_CANCELLED',
      message: '登录已取消。'
    })
    expect(mapOAuthCallbackError(null, null)).toBeNull()
  })

  it('maps other callback errors to a safe OAUTH_CALLBACK_FAILED message', () => {
    const error = mapOAuthCallbackError(
      'server_error',
      `${'x'.repeat(400)}\u0000<br>`
    )
    expect(error).toMatchObject({ code: 'OAUTH_CALLBACK_FAILED' })
    expect(error?.message.length).toBeLessThanOrEqual(200)
    expect(error?.message).not.toContain('\u0000')
  })

  it('exchanges the code and reads userinfo from local Janus and skin servers', async () => {
    const uuid = '7f3c9a2e5b8d4c1f9e6a0b7d2c4f8e13'
    let tokenForm: URLSearchParams | null = null
    let userInfoAuthorization = ''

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
            access_token: 'oauth-access-token-test',
            refresh_token: 'oauth-refresh-token-test',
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
      userInfoAuthorization = String(request.headers.authorization ?? '')
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          sub: 'user-1',
          nickname: 'Sprout',
          picture: 'https://skin.example.com/avatar/user/1',
          selectedProfile: { id: uuid, name: 'SproutE2E' }
        })
      )
    })
    servers.push(janus, skin)

    const janusPort = await listen(janus)
    const skinPort = await listen(skin)
    const issuerUrl = `https://127.0.0.1:${janusPort}`
    const skinSiteUrl = `https://127.0.0.1:${skinPort}`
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
        if (url.port === String(janusPort)) {
          url.protocol = 'http:'
        } else if (url.port === String(skinPort)) {
          url.protocol = 'http:'
        }
        return originalFetch(url, init)
      }
    )

    let openedAuthorizationUrl = ''
    let callbackUrl = ''
    const result = await startYggdrasilConnectLogin({
      issuerUrl,
      clientId: '1',
      skinSiteUrl,
      timeoutMs: 5_000,
      openExternal: async (authorizationUrl) => {
        openedAuthorizationUrl = authorizationUrl
        const authUrl = new URL(authorizationUrl)
        const redirectUri = authUrl.searchParams.get('redirect_uri')
        expect(redirectUri).toBeTruthy()
        callbackUrl = redirectUri!
        const callback = new URL(redirectUri!)
        callback.searchParams.set('code', 'authorization-code-test')
        callback.searchParams.set('state', authUrl.searchParams.get('state')!)
        const response = await originalFetch(callback)
        expect(response.status).toBe(200)
        expect(await response.text()).toContain('登录完成，请返回初芽启动器')
      }
    })

    expect(result.accessToken).toBe('oauth-access-token-test')
    expect(result.refreshToken).toBe('oauth-refresh-token-test')
    expect(result.expiresIn).toBe(259_200)
    expect(result.userInfo).toEqual({
      sub: 'user-1',
      nickname: 'Sprout',
      selectedProfile: { id: uuid, name: 'SproutE2E' }
    })
    expect(userInfoAuthorization).toBe('Bearer oauth-access-token-test')

    const authUrl = new URL(openedAuthorizationUrl)
    expect(authUrl.searchParams.get('scope')).toBe(YGGDRASIL_CONNECT_SCOPE)
    expect(tokenForm).not.toBeNull()
    expect(tokenForm!.get('grant_type')).toBe('authorization_code')
    expect(tokenForm!.get('code')).toBe('authorization-code-test')
    expect(tokenForm!.get('redirect_uri')).toBe(callbackUrl)
    expect(tokenForm!.get('client_id')).toBe('1')
    const verifier = tokenForm!.get('code_verifier') ?? ''
    expect(verifier).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/)
    expect(authUrl.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(verifier).digest('base64url')
    )
  })
})
