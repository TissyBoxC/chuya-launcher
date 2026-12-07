import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { execFile } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { materializePayload } from '../src/main/payload-materializer'
import { buildLaunchPlan } from '../src/main/launch-plan'
import {
  verifyServerBundle,
  verifyServerLaunchPlan
} from '../src/main/bundle-integrity'

const execFileAsync = promisify(execFile)

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
    getPath: () => process.env.TEMP ?? 'C:\\Temp',
    getAppPath: () => process.cwd()
  }
}))

const realPayloadEnv = process.env.CHUYA_REAL_PAYLOAD?.trim()
const launcherRoot = process.cwd()
const realPayload =
  realPayloadEnv && realPayloadEnv !== '1'
    ? realPayloadEnv
    : path.join(launcherRoot, 'resources', 'game', '.minecraft')
const javaPath =
  process.env.CHUYA_JAVA_PATH?.trim() ||
  'C:\\Program Files\\Java\\jdk-21.0.10\\bin\\java.exe'
const authlibPath = path.join(launcherRoot, 'resources', 'authlib-injector.jar')
const realPayloadAvailable = Boolean(realPayloadEnv)

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-real-payload-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => removeDirectory(directory))
  )
})

async function removeDirectory(directory: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await rm(directory, { recursive: true, force: true })
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      const retryable =
        code === 'EBUSY' || code === 'EPERM' || code === 'ENOTEMPTY'
      if (!retryable || attempt === 7) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
    }
  }
}

describe.skipIf(!realPayloadAvailable)('real bundled Clark payload', () => {
  it(
    'handles first run, second run, and repair while preserving existing player data',
    async () => {
      const root = await temporaryDirectory()
      const target = path.join(root, '.minecraft')
      const marker = path.join(root, '.payload-complete.json')
      const progressFiles: string[] = []

      const first = await materializePayload(realPayload, target, marker, (progress) => {
        if (progress.currentFile) progressFiles.push(progress.currentFile)
      })
      expect(first).not.toBeNull()
      expect(first?.totalFiles).toBeGreaterThan(14_000)
      expect(first?.copiedFiles).toBeGreaterThan(14_000)
      expect(first?.totalBytes).toBeGreaterThan(2 * 1024 * 1024 * 1024)
      expect(progressFiles.length).toBeGreaterThan(10)
      expect(
        (await stat(path.join(target, 'versions', 'Clark', 'Clark.json'))).size
      ).toBeGreaterThan(1000)
      expect(
        (await stat(path.join(target, 'versions', 'Clark', 'mods', 'chuyaguard-1.0.0.jar'))).size
      ).toBeGreaterThan(1000)
      console.log(
        `[real-payload] first run copied=${first?.copiedFiles} files=${first?.totalFiles} bytes=${first?.totalBytes}`
      )

      const markerPayload = JSON.parse(await readFile(marker, 'utf8')) as {
        version: number
        fileCount: number
      }
      expect(markerPayload.version).toBe(3)
      expect(markerPayload.fileCount).toBe(first?.totalFiles)

      const bundle = await verifyServerBundle(
        target,
        path.join(launcherRoot, 'resources')
      )
      expect(bundle.payload.clarkMods).toBe(242)
      expect(
        bundle.payload.guardJar
      ).toBe('versions/Clark/mods/chuyaguard-1.0.0.jar')

      const second = await materializePayload(realPayload, target, marker, () => undefined)
      expect(second?.copiedFiles).toBe(0)
      expect(second?.repaired).toBe(false)
      console.log(
        `[real-payload] second run copied=${second?.copiedFiles} repaired=${String(second?.repaired)}`
      )

      const configPath = path.join(
        target,
        'versions',
        'Clark',
        'config',
        'advanced_ae-client.toml'
      )
      const optionsPath = path.join(target, 'options.txt')
      const savePath = path.join(target, 'saves', 'ChuyaTest', 'level.dat')
      await mkdir(path.dirname(savePath), { recursive: true })
      await writeFile(configPath, 'user-config-value', 'utf8')
      await writeFile(optionsPath, 'user-options-value', 'utf8')
      await writeFile(savePath, 'user-save-value', 'utf8')
      await rm(path.join(target, 'versions', 'Clark', 'mods', 'chuyaguard-1.0.0.jar'))

      const repaired = await materializePayload(realPayload, target, marker, () => undefined)
      expect(repaired?.repaired).toBe(true)
      expect(repaired?.copiedFiles).toBeGreaterThanOrEqual(1)
      expect(await readFile(configPath, 'utf8')).toBe('user-config-value')
      expect(await readFile(optionsPath, 'utf8')).toBe('user-options-value')
      expect(await readFile(savePath, 'utf8')).toBe('user-save-value')
      expect(
        (await stat(path.join(target, 'versions', 'Clark', 'mods', 'chuyaguard-1.0.0.jar'))).size
      ).toBeGreaterThan(1000)
      console.log(
        `[real-payload] repair copied=${repaired?.copiedFiles} protected=${repaired?.protectedFiles}`
      )
    },
    600_000
  )

  it(
    'builds a real Clark launch plan and extracts LWJGL natives',
    async () => {
      const root = await temporaryDirectory()
      const nativesDir = path.join(root, 'natives')
      expect(await stat(javaPath)).toBeTruthy()
      expect(await stat(authlibPath)).toBeTruthy()

      const plan = await buildLaunchPlan({
        gameRoot: realPayload,
        versionId: 'Clark',
        javaPath,
        memoryMb: 8192,
        auth: {
          accessToken: 'real-payload-test-token',
          clientToken: 'real-payload-test-client',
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
        launcherVersion: '0.1.0'
      })

      expect(plan.summary.mcVersion).toBe('1.21.1')
      expect(plan.summary.loader).toBe('NeoForge')
      expect(plan.summary.modCount).toBeGreaterThan(200)
      expect(plan.classpath.some((entry) => entry.includes('natives-windows'))).toBe(
        false
      )
      expect(plan.args).toContain(`-Djava.library.path=${nativesDir}`)
      expect(plan.args.join('\n')).toContain('authlib-injector.jar')
      expect(plan.args).toContain('--quickPlayMultiplayer')
      const payloadMarker = JSON.parse(
        await readFile(
          path.join(launcherRoot, 'resources', 'game', 'payload.json'),
          'utf8'
        )
      ) as { clarkMods: number }
      expect(() =>
        verifyServerLaunchPlan(plan.summary, payloadMarker.clarkMods)
      ).not.toThrow()

      const extracted = (await readdir(nativesDir, { recursive: true }))
        .map((entry) => entry.toString())
        .filter((entry) => entry.toLowerCase().endsWith('.dll'))
      expect(extracted.length).toBeGreaterThanOrEqual(8)
      expect(extracted.some((entry) => entry.toLowerCase().endsWith('lwjgl.dll'))).toBe(
        true
      )
      expect(
        extracted.some((entry) => entry.toLowerCase().endsWith('glfw.dll'))
      ).toBe(true)
      console.log(
        `[real-payload] plan classpath=${plan.classpath.length} nativeDlls=${extracted.length} mods=${plan.summary.modCount}`
      )

      const javacPath = path.join(path.dirname(javaPath), 'javac.exe')
      const lwjglJar = path.join(
        realPayload,
        'libraries',
        'org',
        'lwjgl',
        'lwjgl',
        '3.3.3',
        'lwjgl-3.3.3.jar'
      )
      const probeDir = path.join(root, 'probe')
      const classesDir = path.join(root, 'probe-classes')
      await mkdir(probeDir, { recursive: true })
      await mkdir(classesDir, { recursive: true })
      const probeSource = path.join(probeDir, 'NativeProbe.java')
      await writeFile(
        probeSource,
        [
          'public final class NativeProbe {',
          '  public static void main(String[] args) {',
          '    org.lwjgl.system.Library.initialize();',
          '    System.out.println("LWJGL=" + org.lwjgl.Version.getVersion());',
          '    System.out.println("PLATFORM=" + org.lwjgl.system.Platform.get().getName());',
          '    System.out.println("NATIVE=loaded");',
          '  }',
          '}'
        ].join('\n'),
        'utf8'
      )
      await execFileAsync(javacPath, ['-encoding', 'UTF-8', '-cp', lwjglJar, '-d', classesDir, probeSource], {
        windowsHide: true,
        timeout: 30_000
      })
      const classpathSeparator = process.platform === 'win32' ? ';' : ':'
      const probe = await execFileAsync(
        javaPath,
        [
          `-Djava.library.path=${nativesDir}`,
          '-cp',
          `${lwjglJar}${classpathSeparator}${classesDir}`,
          'NativeProbe'
        ],
        {
          windowsHide: true,
          timeout: 30_000,
          env: { ...process.env, PATH: `${path.dirname(javaPath)};${process.env.PATH ?? ''}` }
        }
      )
      expect(probe.stdout).toContain('LWJGL=')
      expect(probe.stdout).toContain('PLATFORM=Windows')
      expect(probe.stdout).toContain('NATIVE=loaded')
      console.log(`[real-java] ${probe.stdout.trim().replace(/\r?\n/g, ' | ')}`)
    },
    120_000
  )
})
