import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createZip } from './helpers/zip'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => process.env.TEMP ?? 'C:\\Temp',
    getAppPath: () => process.cwd()
  }
}))

const { buildLaunchPlan, stripDirectConnectArgs } = await import(
  '../src/main/launch-plan'
)

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-launch-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

describe('launch plan native handling', () => {
  it('extracts natives, strips direct-connect CLI args, and passes guard config to the mod', async () => {
    const root = await temporaryDirectory()
    const gameRoot = path.join(root, '.minecraft')
    const versionDir = path.join(gameRoot, 'versions', 'Test')
    const baseLibrary = path.join(
      gameRoot,
      'libraries',
      'example',
      'base',
      '1.0',
      'base-1.0.jar'
    )
    const nativeLibrary = path.join(
      gameRoot,
      'libraries',
      'org',
      'lwjgl',
      'lwjgl',
      '3.3.3',
      'lwjgl-3.3.3-natives-windows.jar'
    )
    const clientJar = path.join(versionDir, 'Test.jar')
    const assetIndex = path.join(gameRoot, 'assets', 'indexes', '17.json')
    const javaPath = path.join(root, 'java.exe')
    const authlibPath = path.join(root, 'authlib-injector.jar')
    const nativesDir = path.join(root, 'natives')

    await mkdir(versionDir, { recursive: true })
    await mkdir(path.dirname(baseLibrary), { recursive: true })
    await mkdir(path.dirname(nativeLibrary), { recursive: true })
    await mkdir(path.dirname(assetIndex), { recursive: true })
    await writeFile(baseLibrary, 'base')
    await writeFile(nativeLibrary, createZip([{ name: 'lwjgl.dll', data: 'dll-bytes' }]))
    await writeFile(clientJar, 'client')
    await writeFile(assetIndex, '{}')
    await writeFile(javaPath, '')
    await writeFile(authlibPath, '')
    await writeFile(
      path.join(versionDir, 'Test.json'),
      JSON.stringify({
        id: 'Test',
        type: 'release',
        mainClass: 'net.minecraft.client.main.Main',
        assets: '17',
        assetIndex: { id: '17' },
        javaVersion: { majorVersion: 21 },
        libraries: [
          {
            name: 'example:base:1.0',
            downloads: {
              artifact: { path: 'example/base/1.0/base-1.0.jar' }
            }
          },
          {
            name: 'org.lwjgl:lwjgl:3.3.3:natives-windows',
            rules: [{ action: 'allow', os: { name: 'windows' } }],
            downloads: {
              artifact: {
                path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar'
              }
            }
          },
          {
            name: 'org.lwjgl:lwjgl:3.3.3:natives-windows-arm64',
            rules: [{ action: 'allow', os: { name: 'windows' } }],
            downloads: {
              artifact: {
                path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows-arm64.jar'
              }
            }
          }
        ],
        arguments: {
          jvm: [
            '-Djava.library.path=${natives_directory}',
            '-Dchuya.autoReconnect=false',
            '-Dchuya.allowMultiplayerScreen=true',
            '-cp',
            '${classpath}'
          ],
          game: [
            '--username',
            '${auth_player_name}',
            '--uuid',
            '${auth_uuid}',
            '--accessToken',
            '${auth_access_token}',
            '--version',
            '${version_name}',
            '--quickPlaySingleplayer',
            'world',
            '--quickPlayRealms=realm-id',
            '--quickPlayMultiplayer=evil.example:25565',
            '--port',
            '25566',
            '--port=25567'
          ]
        }
      }),
      'utf8'
    )

    const plan = await buildLaunchPlan({
      gameRoot,
      versionId: 'Test',
      javaPath,
      memoryMb: 4096,
      auth: {
        accessToken: 'super-secret-token',
        clientToken: 'client-token',
        uuid: '0123456789abcdef0123456789abcdef',
        username: 'Aster',
        userType: 'mojang'
      },
      server: {
        host: 'mc.chuya.example',
        port: 25565,
        name: '初芽',
        autoConnect: true,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      },
      authlibPath,
      yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
      nativesDir,
      launcherVersion: '0.1.0'
    })

    expect(plan.classpath.some((entry) => entry.includes('natives-windows'))).toBe(
      false
    )
    expect(plan.args).toContain(`-Djava.library.path=${nativesDir}`)
    expect(plan.args).not.toContain('--quickPlayMultiplayer')
    expect(plan.args).not.toContain('mc.chuya.example:25565')
    expect(plan.args).not.toContain('--quickPlaySingleplayer')
    expect(plan.args).not.toContain('world')
    expect(plan.args).not.toContain('--quickPlayRealms=realm-id')
    expect(plan.args).not.toContain('--quickPlayMultiplayer=evil.example:25565')
    expect(plan.args).not.toContain('--port')
    expect(plan.args).not.toContain('25566')
    expect(plan.args).not.toContain('--port=25567')
    expect(plan.args).toContain('-Dchuya.forceConnect=true')
    expect(plan.args).toContain('-Dchuya.autoReconnect=true')
    expect(plan.args).toContain('-Dchuya.exitOnPause=true')
    expect(plan.args).toContain('-Dchuya.allowMultiplayerScreen=false')
    expect(plan.args.join('\n')).toContain(
      `-javaagent:${authlibPath}=https://skin.example.com/api/yggdrasil`
    )
    expect(plan.args).not.toContain('-Dchuya.autoReconnect=false')
    expect(plan.args).not.toContain('-Dchuya.allowMultiplayerScreen=true')
    expect(plan.commandPreview).not.toContain('super-secret-token')
    expect(await readFile(path.join(nativesDir, 'lwjgl.dll'), 'utf8')).toBe(
      'dll-bytes'
    )

    const noDirectConnect = await buildLaunchPlan({
      gameRoot,
      versionId: 'Test',
      javaPath,
      memoryMb: 4096,
      auth: {
        accessToken: 'super-secret-token',
        clientToken: 'client-token',
        uuid: '0123456789abcdef0123456789abcdef',
        username: 'Aster',
        userType: 'mojang'
      },
      server: {
        host: 'mc.chuya.example',
        port: 25565,
        name: '初芽',
        autoConnect: false,
        forceExitOnEsc: false,
        allowMultiplayerScreen: true
      },
      authlibPath,
      yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
      nativesDir,
      launcherVersion: '0.1.0'
    })
    expect(noDirectConnect.args).not.toContain('--quickPlayMultiplayer')
    expect(noDirectConnect.args).not.toContain('mc.chuya.example:25565')
    expect(noDirectConnect.args).toContain('-Dchuya.forceConnect=false')
    expect(noDirectConnect.args).toContain('-Dchuya.autoReconnect=false')
    expect(noDirectConnect.args).toContain('-Dchuya.exitOnPause=false')
    expect(noDirectConnect.args).toContain(
      '-Dchuya.allowMultiplayerScreen=true'
    )

    const protectedExtraArgs = await buildLaunchPlan({
      gameRoot,
      versionId: 'Test',
      javaPath,
      memoryMb: 4096,
      auth: {
        accessToken: 'super-secret-token',
        clientToken: 'client-token',
        uuid: '0123456789abcdef0123456789abcdef',
        username: 'Aster',
        userType: 'mojang'
      },
      server: {
        host: 'mc.chuya.example',
        port: 25565,
        name: '初芽',
        autoConnect: true,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      },
      authlibPath,
      yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
      nativesDir,
      extraJvmArgs: [
        '-Dchuya.serverHost=attacker.example',
        '-Dchuya.forceConnect=false',
        '-Daudit.safe=true'
      ]
    })
    expect(protectedExtraArgs.args).toContain('-Daudit.safe=true')
    expect(protectedExtraArgs.args).not.toContain(
      '-Dchuya.serverHost=attacker.example'
    )
    expect(protectedExtraArgs.args).not.toContain(
      '-Dchuya.forceConnect=false'
    )
    expect(protectedExtraArgs.args).toContain(
      '-Dchuya.serverHost=mc.chuya.example'
    )
    expect(protectedExtraArgs.args).toContain('-Dchuya.forceConnect=true')

    const standalone = await buildLaunchPlan({
      gameRoot,
      versionId: 'Test',
      javaPath,
      memoryMb: 4096,
      auth: {
        accessToken: 'super-secret-token',
        clientToken: 'client-token',
        uuid: '0123456789abcdef0123456789abcdef',
        username: 'Aster',
        userType: 'mojang'
      },
      server: null,
      authlibPath,
      yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
      nativesDir,
      launcherVersion: '0.1.0'
    })
    expect(
      standalone.args.some((argument) => argument.startsWith('-Dchuya.serverHost='))
    ).toBe(false)
    expect(standalone.args).not.toContain('--quickPlaySingleplayer')
    expect(standalone.args).not.toContain('world')
    expect(standalone.args).not.toContain('--quickPlayRealms=realm-id')
    expect(standalone.args).not.toContain('--quickPlayMultiplayer=evil.example:25565')
    expect(standalone.args.join('\n')).toContain(
      `-javaagent:${authlibPath}=https://skin.example.com/api/yggdrasil`
    )

    const developmentLoopback = await buildLaunchPlan({
      gameRoot,
      versionId: 'Test',
      javaPath,
      memoryMb: 4096,
      auth: {
        accessToken: 'super-secret-token',
        clientToken: 'client-token',
        uuid: '0123456789abcdef0123456789abcdef',
        username: 'Aster',
        userType: 'mojang'
      },
      server: {
        host: 'mc.chuya.example',
        port: 25565,
        name: '初芽',
        autoConnect: false,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      },
      authlibPath,
      yggdrasilBaseUrl: 'http://127.0.0.1:8080/',
      nativesDir,
      packaged: false
    })
    expect(
      developmentLoopback.args.some((argument) =>
        argument.includes('127.0.0.1:8080')
      )
    ).toBe(true)

    await expect(
      buildLaunchPlan({
        gameRoot,
        versionId: 'Test',
        javaPath,
        memoryMb: 4096,
        auth: {
          accessToken: 'super-secret-token',
          clientToken: 'client-token',
          uuid: '0123456789abcdef0123456789abcdef',
          username: 'Aster',
          userType: 'mojang'
        },
        server: {
          host: 'mc.chuya.example',
          port: 25565,
          name: '初芽',
          autoConnect: true,
          forceExitOnEsc: true,
          allowMultiplayerScreen: false
        },
        authlibPath,
        yggdrasilBaseUrl: 'http://127.0.0.1:8080/',
        nativesDir,
        packaged: true
      })
    ).rejects.toMatchObject({ code: 'YGGDRASIL_INSECURE' })

    await expect(
      buildLaunchPlan({
        gameRoot,
        versionId: 'Test',
        javaPath,
        memoryMb: 4096,
        auth: {
          accessToken: 'super-secret-token',
          clientToken: 'client-token',
          uuid: '0123456789abcdef0123456789abcdef',
          username: 'Aster',
          userType: 'mojang'
        },
        server: {
          host: '127.0.0.1',
          port: 25565,
          name: '初芽',
          autoConnect: true,
          forceExitOnEsc: true,
          allowMultiplayerScreen: false
        },
        authlibPath,
        yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
        nativesDir,
        packaged: true
      })
    ).rejects.toMatchObject({ code: 'SERVER_ENDPOINT_UNSAFE' })
  })

  it('strips every quickPlay variant, including separate and = values', () => {
    expect(
      stripDirectConnectArgs([
        '--username',
        'Aster',
        '--quickPlaySingleplayer',
        'world',
        '--quickPlayRealms=realm-id',
        'keep-after-equals',
        '--quickPlayMultiplayer=evil.example:25565',
        '--quickPlayLegacy',
        'legacy-value',
        '--server',
        'evil.example',
        '--port=25565',
        '--version',
        'Test'
      ])
    ).toEqual(['--username', 'Aster', 'keep-after-equals', '--version', 'Test'])
  })

  it('rejects non-finite memory, path traversal, and invalid server ports', async () => {
    const root = await temporaryDirectory()
    const common = {
      gameRoot: path.join(root, '.minecraft'),
      versionId: 'Clark',
      javaPath: path.join(root, 'java.exe'),
      memoryMb: 4096,
      auth: {
        accessToken: 'token',
        clientToken: 'client',
        uuid: '0123456789abcdef0123456789abcdef',
        username: 'Aster',
        userType: 'mojang'
      },
      server: {
        host: 'mc.chuya.example',
        port: 25565,
        name: '初芽',
        autoConnect: true,
        forceExitOnEsc: true,
        allowMultiplayerScreen: false
      },
      authlibPath: path.join(root, 'authlib-injector.jar'),
      yggdrasilBaseUrl: 'https://skin.example.com/api/yggdrasil',
      nativesDir: path.join(root, 'natives')
    }

    await expect(
      buildLaunchPlan({ ...common, memoryMb: Number.NaN })
    ).rejects.toMatchObject({ code: 'MEMORY_INVALID' })
    await expect(
      buildLaunchPlan({ ...common, versionId: '../evil' })
    ).rejects.toMatchObject({ code: 'VERSION_ID_INVALID' })
    await expect(
      buildLaunchPlan({ ...common, server: { ...common.server, port: 0 } })
    ).rejects.toMatchObject({ code: 'SERVER_PORT_INVALID' })
  })
})
