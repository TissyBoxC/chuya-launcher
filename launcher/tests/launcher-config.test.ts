import {
  readFile,
  mkdir,
  mkdtemp,
  rm,
  writeFile
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEV_DEFAULT_BACKEND_URL,
  loadLauncherConfig,
  parseBackendUrl
} from '../src/main/launcher-config'
import { CHUYA_BACKEND_URL } from '../src/shared/endpoints'

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-launcher-config-'))
  temporaryDirectories.push(directory)
  return directory
}

async function writeConfig(
  root: string,
  config: Record<string, unknown>
): Promise<void> {
  const file = path.join(root, 'config', 'launcher.json')
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(config), 'utf8')
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

describe('launcher runtime configuration', () => {
  it('ships a valid production config inside resources/config', async () => {
    const raw = await readFile(
      path.join(process.cwd(), 'resources', 'config', 'launcher.json'),
      'utf8'
    )
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Record<string, unknown>
    expect(parsed.environment).toBe('production')
    expect(
      parseBackendUrl(parsed.backendUrl, {
        production: true,
        source: 'resources/config/launcher.json'
      })
    ).toBe(CHUYA_BACKEND_URL)
  })

  it('uses environment or localhost only in development', async () => {
    const root = await temporaryDirectory()
    const defaults = await loadLauncherConfig({
      isPackaged: false,
      resourceRoot: root,
      env: {}
    })
    expect(defaults.backendUrl).toBe(DEV_DEFAULT_BACKEND_URL)
    expect(defaults.source).toBe('development-default')

    const fromEnv = await loadLauncherConfig({
      isPackaged: false,
      resourceRoot: root,
      env: { CHUYA_BACKEND_URL: 'https://dev.example.com/api' }
    })
    expect(fromEnv.backendUrl).toBe('https://dev.example.com/api')
    expect(fromEnv.source).toBe('development-env')
  })

  it('reads a production config from the packaged resources root', async () => {
    const root = await temporaryDirectory()
    await writeConfig(root, {
      backendUrl: 'https://launcher.103-79-184-61.sslip.io/api',
      environment: 'production'
    })

    const config = await loadLauncherConfig({
      isPackaged: true,
      resourceRoot: root,
      env: {}
    })
    expect(config.backendUrl).toBe('https://launcher.103-79-184-61.sslip.io/api')
    expect(config.environment).toBe('production')
    expect(config.source).toBe('packaged-file')
  })

  it('accepts a packaged config written with a UTF-8 BOM', async () => {
    const root = await temporaryDirectory()
    const file = path.join(root, 'config', 'launcher.json')
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(
      file,
      `\uFEFF${JSON.stringify({
        backendUrl: 'https://launcher.103-79-184-61.sslip.io/api',
        environment: 'production'
      })}`,
      'utf8'
    )

    const config = await loadLauncherConfig({
      isPackaged: true,
      resourceRoot: root,
      env: {}
    })
    expect(config.backendUrl).toBe('https://launcher.103-79-184-61.sslip.io/api')
    expect(config.source).toBe('packaged-file')
  })

  it('allows http loopback only in non-packaged development', async () => {
    const root = await temporaryDirectory()
    const config = await loadLauncherConfig({
      isPackaged: false,
      resourceRoot: root,
      env: { CHUYA_BACKEND_URL: 'http://127.0.0.1:8787' }
    })
    expect(config.backendUrl).toBe('http://127.0.0.1:8787')
    console.log(`[launcher-config:dev-http] ${JSON.stringify(config)}`)
  })

  it('rejects insecure http in packaged production mode', async () => {
    const root = await temporaryDirectory()
    await writeConfig(root, {
      backendUrl: 'http://launcher.103-79-184-61.sslip.io',
      environment: 'production'
    })
    let observed: unknown
    try {
      await loadLauncherConfig({ isPackaged: true, resourceRoot: root, env: {} })
    } catch (error) {
      observed = error
    }
    console.log(`[launcher-config:prod-http] ${JSON.stringify(observed)}`)
    expect(observed).toMatchObject({ code: 'LAUNCHER_CONFIG_INVALID' })
  })

  it('refuses missing, malformed, non-production, and localhost packaged configs', async () => {
    const missing = await temporaryDirectory()
    await expect(
      loadLauncherConfig({ isPackaged: true, resourceRoot: missing, env: {} })
    ).rejects.toMatchObject({ code: 'LAUNCHER_CONFIG_MISSING' })

    const malformed = await temporaryDirectory()
    await writeConfig(malformed, {
      backendUrl: 'not a url',
      environment: 'production'
    })
    await expect(
      loadLauncherConfig({ isPackaged: true, resourceRoot: malformed, env: {} })
    ).rejects.toMatchObject({ code: 'LAUNCHER_CONFIG_INVALID' })

    const nonProduction = await temporaryDirectory()
    await writeConfig(nonProduction, {
      backendUrl: 'https://launcher.103-79-184-61.sslip.io',
      environment: 'development'
    })
    await expect(
      loadLauncherConfig({
        isPackaged: true,
        resourceRoot: nonProduction,
        env: {}
      })
    ).rejects.toMatchObject({ code: 'LAUNCHER_CONFIG_INVALID' })

    const localhost = await temporaryDirectory()
    await writeConfig(localhost, {
      backendUrl: 'http://127.0.0.1:8787',
      environment: 'production'
    })
    await expect(
      loadLauncherConfig({ isPackaged: true, resourceRoot: localhost, env: {} })
    ).rejects.toMatchObject({ code: 'LAUNCHER_CONFIG_INVALID' })

  })

  it('rejects every loopback and unspecified host spelling in production', () => {
    const rejected = [
      'https://localhost',
      'https://localhost.',
      'https://mc.localhost',
      'https://localhost.localdomain',
      'https://127.0.0.1',
      'https://127.1.2.3',
      'https://2130706433',
      'https://0x7f000001',
      'https://0177.0.0.1',
      'https://[::]',
      'https://[::1]',
      'https://[0:0:0:0:0:0:0:1]',
      'https://[::ffff:127.0.0.1]',
      'https://[::ffff:7f00:1]',
      'https://[0:0:0:0:0:ffff:127.0.0.1]',
      'https://[::127.0.0.1]',
      'https://[64:ff9b::127.0.0.1]',
      'https://0.0.0.0',
      'https://[::ffff:0.0.0.0]'
    ]
    for (const value of rejected) {
      expect(
        () => parseBackendUrl(value, { production: true, source: 'round6-test' }),
        value
      ).toThrowError(expect.objectContaining({ code: 'LAUNCHER_CONFIG_INVALID' }))
    }
  })

  it('keeps public production hosts and non-packaged loopback development working', () => {
    for (const value of [
      'https://launcher.103-79-184-61.sslip.io',
      'https://8.8.8.8',
      'https://[2001:4860:4860::8888]',
      'https://localhost.example.com'
    ]) {
      expect(parseBackendUrl(value, { production: true })).toBe(value)
    }
    expect(parseBackendUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787')
  })
})
