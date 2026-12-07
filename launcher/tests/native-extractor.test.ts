import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  extractNativeLibraries,
  readZipEntries
} from '../src/main/native-extractor'
import { createZip } from './helpers/zip'

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-native-'))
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

describe('native library extraction', () => {
  it('extracts DLLs, keeps nested files, and skips META-INF', async () => {
    const root = await temporaryDirectory()
    const jarPath = path.join(root, 'lwjgl-natives.jar')
    const nativesDir = path.join(root, 'natives')
    await writeFile(
      jarPath,
      createZip([
        { name: 'lwjgl.dll', data: 'fake-lwjgl-dll' },
        { name: 'nested/glfw.dll', data: 'fake-glfw-dll' },
        { name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0' },
        { name: 'excluded/not-needed.dll', data: 'excluded' }
      ])
    )

    const result = await extractNativeLibraries(
      [
        {
          name: 'org.lwjgl:lwjgl:3.3.3:natives-windows',
          jarPath,
          extractExclude: ['excluded/']
        }
      ],
      nativesDir
    )

    expect(result.dllFiles.sort()).toEqual(['lwjgl.dll', 'nested/glfw.dll'])
    expect(result.files).not.toContain('META-INF/MANIFEST.MF')
    expect(result.files).not.toContain('excluded/not-needed.dll')
    expect(await readFile(path.join(nativesDir, 'lwjgl.dll'), 'utf8')).toBe(
      'fake-lwjgl-dll'
    )
    expect((await stat(path.join(nativesDir, 'nested', 'glfw.dll'))).size).toBe(
      'fake-glfw-dll'.length
    )
  })

  it('rejects unsafe archive paths', async () => {
    const root = await temporaryDirectory()
    const jarPath = path.join(root, 'malicious.jar')
    await writeFile(
      jarPath,
      createZip([{ name: '../outside.dll', data: 'not allowed' }])
    )

    await expect(
      extractNativeLibraries(
        [{ name: 'test:native:1.0:natives-windows', jarPath }],
        path.join(root, 'natives')
      )
    ).rejects.toThrow(/不安全的 ZIP 路径/)
  })

  it('parses central directory entries for real native-style archives', () => {
    const archive = createZip([
      { name: 'lwjgl.dll', data: 'dll', compress: true },
      { name: 'version.txt', data: '3.3.3', compress: false }
    ])
    const entries = readZipEntries(archive)
    expect(entries.map((entry) => entry.name)).toEqual(['lwjgl.dll', 'version.txt'])
    expect(entries[1]?.compressionMethod).toBe(0)
  })
})
