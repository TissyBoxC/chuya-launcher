import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  utimes,
  writeFile
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { materializePayload } from '../src/main/payload-materializer'
import type { BootstrapProgress } from '../src/shared/types'

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-payload-'))
  temporaryDirectories.push(directory)
  return directory
}

async function write(relativePath: string, content: string): Promise<void> {
  const absolutePath = path.join(testRoot, relativePath)
  await mkdir(path.dirname(absolutePath), { recursive: true })
  await writeFile(absolutePath, content, 'utf8')
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

let testRoot = ''

async function createSource(): Promise<string> {
  testRoot = await temporaryDirectory()
  const source = path.join(testRoot, 'source', '.minecraft')
  await mkdir(source, { recursive: true })
  await write('source/.minecraft/versions/Clark/Clark.json', '{"id":"Clark"}')
  await write('source/.minecraft/versions/Clark/Clark.jar', 'client-jar')
  await write('source/.minecraft/libraries/example/lib.jar', 'library')
  await write('source/.minecraft/mods/core.jar', 'pack-mod')
  await write('source/.minecraft/config/default.toml', 'pack-config')
  await write('source/.minecraft/config/added.toml', 'pack-added-config')
  await write('source/.minecraft/defaultconfigs/base.toml', 'pack-default')
  await write('source/.minecraft/kubejs/startup.js', 'pack-kubejs')
  await write('source/.minecraft/tacz/gun.json', 'pack-tacz')
  await write('source/.minecraft/resourcepacks/pack.zip', 'pack-resource')
  await write('source/.minecraft/shaderpacks/shader.zip', 'pack-shader')
  await write('source/.minecraft/options.txt', 'pack-options')
  await write('source/.minecraft/saves/world/level.dat', 'pack-save')
  return source
}

describe('recoverable payload materialization', () => {
  it('repairs a partial target while preserving every user-owned config and save', async () => {
    const source = await createSource()
    const target = path.join(testRoot, 'target', '.minecraft')
    const marker = path.join(testRoot, 'target', '.payload-complete.json')

    await mkdir(path.join(target, 'versions', 'Clark'), { recursive: true })
    await write('target/.minecraft/options.txt', 'user-options')
    await write('target/.minecraft/saves/world/level.dat', 'user-save')
    await write('target/.minecraft/config/default.toml', 'user-config')
    await write('target/.minecraft/kubejs/startup.js', 'user-kubejs')
    await write('target/.minecraft/tacz/gun.json', 'user-tacz')
    await write('target/.minecraft/resourcepacks/pack.zip', 'user-resource')
    await write('target/.minecraft/shaderpacks/shader.zip', 'user-shader')
    await write('target/.minecraft/logs/latest.log', 'user-log')

    const progress: BootstrapProgress[] = []
    const result = await materializePayload(source, target, marker, (item) =>
      progress.push(item)
    )

    expect(result).not.toBeNull()
    expect(result?.repaired).toBe(true)
    expect(result?.protectedFiles).toBeGreaterThanOrEqual(7)
    expect(await readFile(path.join(target, 'mods', 'core.jar'), 'utf8')).toBe(
      'pack-mod'
    )
    expect(await readFile(path.join(target, 'config', 'added.toml'), 'utf8')).toBe(
      'pack-added-config'
    )
    expect(await readFile(path.join(target, 'options.txt'), 'utf8')).toBe(
      'user-options'
    )
    expect(await readFile(path.join(target, 'config', 'default.toml'), 'utf8')).toBe(
      'user-config'
    )
    expect(await readFile(path.join(target, 'kubejs', 'startup.js'), 'utf8')).toBe(
      'user-kubejs'
    )
    expect(await readFile(path.join(target, 'tacz', 'gun.json'), 'utf8')).toBe(
      'user-tacz'
    )
    expect(
      await readFile(path.join(target, 'resourcepacks', 'pack.zip'), 'utf8')
    ).toBe('user-resource')
    expect(
      await readFile(path.join(target, 'shaderpacks', 'shader.zip'), 'utf8')
    ).toBe('user-shader')
    expect(await readFile(path.join(target, 'saves', 'world', 'level.dat'), 'utf8')).toBe(
      'user-save'
    )
    expect(progress.at(-1)?.done).toBe(true)
    expect(progress.at(-1)?.progress).toBe(1)
    const completion = JSON.parse(await readFile(marker, 'utf8')) as {
      version: number
      fingerprint: string
    }
    expect(completion.version).toBe(3)
    expect(completion.fingerprint).toMatch(/^[a-f0-9]{64}$/)
  })

  it('restores a deleted core file even when a completion marker already exists', async () => {
    const source = await createSource()
    const target = path.join(testRoot, 'target', '.minecraft')
    const marker = path.join(testRoot, 'target', '.payload-complete.json')
    await materializePayload(source, target, marker, () => undefined)

    const intact = await materializePayload(source, target, marker, () => undefined)
    expect(intact?.copiedFiles).toBe(0)
    expect(intact?.repaired).toBe(false)

    await rm(path.join(target, 'mods', 'core.jar'))
    const repaired = await materializePayload(source, target, marker, () => undefined)
    expect(repaired?.repaired).toBe(true)
    expect(repaired?.copiedFiles).toBe(1)
    expect((await stat(path.join(target, 'mods', 'core.jar'))).size).toBe(
      'pack-mod'.length
    )
  })

  it('copies pack defaults on a fresh installation', async () => {
    const source = await createSource()
    const target = path.join(testRoot, 'fresh', '.minecraft')
    const marker = path.join(testRoot, 'fresh', '.payload-complete.json')

    const result = await materializePayload(source, target, marker, () => undefined)
    expect(result?.repaired).toBe(false)
    expect(await readFile(path.join(target, 'options.txt'), 'utf8')).toBe(
      'pack-options'
    )
    expect(await readFile(path.join(target, 'config', 'default.toml'), 'utf8')).toBe(
      'pack-config'
    )
    expect(await readFile(path.join(target, 'saves', 'world', 'level.dat'), 'utf8')).toBe(
      'pack-save'
    )
  })

  it('detects same-size target corruption and same-size source updates by content hash', async () => {
    const source = await createSource()
    const target = path.join(testRoot, 'target', '.minecraft')
    const marker = path.join(testRoot, 'target', '.payload-complete.json')
    const sourceVersion = path.join(source, 'versions', 'Clark', 'Clark.json')
    const targetVersion = path.join(target, 'versions', 'Clark', 'Clark.json')
    const progress: BootstrapProgress[] = []

    await writeFile(sourceVersion, 'AAAAAA', 'utf8')
    await materializePayload(source, target, marker, (item) => progress.push(item))
    expect(progress.some((item) => item.currentFile.includes('校验源文件'))).toBe(
      true
    )
    expect(await readFile(targetVersion, 'utf8')).toBe('AAAAAA')

    await writeFile(targetVersion, 'BBBBBB', 'utf8')
    const corrupted = await materializePayload(source, target, marker, () => undefined)
    expect(corrupted?.copiedFiles).toBeGreaterThanOrEqual(1)
    expect(corrupted?.repaired).toBe(true)
    expect(await readFile(targetVersion, 'utf8')).toBe('AAAAAA')

    await writeFile(sourceVersion, 'CCCCCC', 'utf8')
    const later = new Date(Date.now() + 5_000)
    await utimes(sourceVersion, later, later)
    const updated = await materializePayload(source, target, marker, () => undefined)
    expect(updated?.copiedFiles).toBeGreaterThanOrEqual(1)
    expect(await readFile(targetVersion, 'utf8')).toBe('CCCCCC')
    const completion = JSON.parse(await readFile(marker, 'utf8')) as {
      version: number
      files: Array<{ path: string; sha256: string }>
    }
    expect(completion.version).toBe(3)
    expect(completion.files.find((file) => file.path.endsWith('Clark.json'))?.sha256)
      .toMatch(/^[a-f0-9]{64}$/)
  })

  it('coalesces progress reports when inspecting thousands of files', async () => {
    const source = await createSource()
    for (let index = 0; index < 1_000; index += 1) {
      await write(
        `source/.minecraft/config/bulk/file-${String(index).padStart(4, '0')}.toml`,
        'x'
      )
    }
    const target = path.join(testRoot, 'bulk', '.minecraft')
    const marker = path.join(testRoot, 'bulk', '.payload-complete.json')
    const progress: BootstrapProgress[] = []

    await materializePayload(source, target, marker, (item) => progress.push(item))

    expect(progress.length).toBeLessThan(300)
    expect(progress.at(-1)?.done).toBe(true)
    expect(progress.at(-1)?.progress).toBe(1)
  })
})
