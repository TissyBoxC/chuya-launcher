import { describe, expect, it } from 'vitest'
import {
  collectAuthAllowedOrigins,
  isAllowedAuthNavigation,
  isAllowedMainNavigation
} from '../src/main/navigation-policy'

const packagedRendererUrl =
  'file:///C:/Program%20Files/Chuya/resources/app.asar/out/renderer/index.html'

describe('main window navigation policy', () => {
  it('allows only the exact packaged renderer file in production', () => {
    const policy = { packagedRendererUrl }
    expect(
      isAllowedMainNavigation(
        'file:///C:/Program%20Files/Chuya/resources/app.asar/out/renderer/index.html',
        policy
      )
    ).toBe(true)
    expect(
      isAllowedMainNavigation(
        'file:///C:/Program%20Files/Chuya/resources/app.asar/out/renderer/index.html#/home',
        policy
      )
    ).toBe(true)
    expect(
      isAllowedMainNavigation(
        'file:///c:/program%20files/chuya/resources/app.asar/out/renderer/index.html',
        policy
      )
    ).toBe(true)
  })

  it('rejects every other renderer-initiated navigation target', () => {
    const policy = { packagedRendererUrl }
    const rejected = [
      'file:///C:/Program%20Files/Chuya/resources/app.asar/out/renderer/other.html',
      'file:///C:/Users/Player/AppData/Roaming/evil.html',
      'file://server/share/evil.html',
      'file:///C:/Program%20Files/Chuya/resources/app.asar/out/renderer/index.html?x=1',
      'http://localhost:5173/',
      'https://evil.example/',
      'data:text/html,<script>alert(1)</script>',
      'javascript:alert(1)',
      'about:blank',
      'not a url'
    ]
    for (const target of rejected) {
      expect(isAllowedMainNavigation(target, policy), target).toBe(false)
    }
  })

  it('allows the configured development origin without allowing other origins', () => {
    const policy = {
      packagedRendererUrl,
      devServerUrl: 'http://localhost:5173/'
    }
    expect(isAllowedMainNavigation('http://localhost:5173/', policy)).toBe(true)
    expect(isAllowedMainNavigation('http://localhost:5173/#/login', policy)).toBe(true)
    expect(isAllowedMainNavigation('http://localhost:5173/src/main.tsx', policy)).toBe(true)
    expect(isAllowedMainNavigation('http://127.0.0.1:5173/', policy)).toBe(false)
    expect(isAllowedMainNavigation('http://localhost:9999/', policy)).toBe(false)
    expect(isAllowedMainNavigation('https://localhost:5173/', policy)).toBe(false)
  })
})

describe('skin-site authentication navigation policy', () => {
  it('collects only valid HTTP(S) origins from bootstrap settings', () => {
    const origins = collectAuthAllowedOrigins([
      'https://skin.chuya.example/register',
      'https://skin.chuya.example/auth/forgot',
      'https://yggdrasil.chuya.example/api/yggdrasil',
      'http://localhost:3000/dev',
      'not a url',
      undefined,
      null,
      'file:///C:/secret.html'
    ])
    expect([...origins].sort()).toEqual([
      'http://localhost:3000',
      'https://skin.chuya.example',
      'https://yggdrasil.chuya.example'
    ])
  })

  it('allows same-origin navigations and redirects only', () => {
    const origins = collectAuthAllowedOrigins([
      'https://skin.chuya.example',
      'https://yggdrasil.chuya.example'
    ])
    expect(
      isAllowedAuthNavigation('https://skin.chuya.example/auth/login', origins)
    ).toBe(true)
    expect(
      isAllowedAuthNavigation('https://skin.chuya.example/auth/callback?code=x', origins)
    ).toBe(true)
    expect(isAllowedAuthNavigation('https://yggdrasil.chuya.example/api/yggdrasil', origins)).toBe(
      true
    )
    for (const target of [
      'https://evil.example/phish',
      'http://skin.chuya.example/auth/login',
      'https://skin.chuya.example.evil.example/login',
      'file:///C:/evil.html',
      'javascript:alert(1)',
      'data:text/html,x',
      'not a url'
    ]) {
      expect(isAllowedAuthNavigation(target, origins), target).toBe(false)
    }
  })

  it('denies every navigation when no valid origin was configured', () => {
    const origins = collectAuthAllowedOrigins(['not a url', undefined])
    expect(isAllowedAuthNavigation('https://skin.chuya.example/', origins)).toBe(false)
  })
})

