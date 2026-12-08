import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

let userDataDirectory = ''

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
    getPath: () => userDataDirectory,
    getAppPath: () => process.cwd()
  }
}))

const { SettingsStore } = await import('../src/main/settings')

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-settings-'))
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

describe('managed launcher settings', () => {
  it('forces the managed backend URL over persisted or patched values', async () => {
    userDataDirectory = await temporaryDirectory()
    await mkdir(userDataDirectory, { recursive: true })
    await writeFile(
      path.join(userDataDirectory, 'settings.json'),
      JSON.stringify({
        version: 1,
        values: {
          backendUrl: 'https://evil.example.com',
          gameRoot: 'D:\\games\\.minecraft',
          versionId: 'Clark',
          javaPath: 'C:\\Java\\bin\\java.exe',
          memoryMb: 8192,
          autoLogin: true,
          closeToTray: false
        }
      }),
      'utf8'
    )

    const store = new SettingsStore('https://launcher.103-79-184-61.sslip.io')
    const loaded = await store.load()
    expect(loaded.backendUrl).toBe('https://launcher.103-79-184-61.sslip.io')
    expect(loaded.gameRoot).toBe('D:\\games\\.minecraft')

    const migratedOnLoad = JSON.parse(
      await readFile(path.join(userDataDirectory, 'settings.json'), 'utf8')
    ) as { values: { backendUrl: string } }
    expect(migratedOnLoad.values.backendUrl).toBe(
      'https://launcher.103-79-184-61.sslip.io'
    )

    const updated = await store.update({
      backendUrl: 'https://another-evil.example.com'
    } as never)
    expect(updated.backendUrl).toBe('https://launcher.103-79-184-61.sslip.io')

    const clearedVersion = await store.update({ versionId: '' })
    expect(clearedVersion.versionId).toBe('')

    const persisted = JSON.parse(
      await readFile(path.join(userDataDirectory, 'settings.json'), 'utf8')
    ) as { values: { backendUrl: string; versionId: string } }
    expect(persisted.values.backendUrl).toBe('https://launcher.103-79-184-61.sslip.io')
    expect(persisted.values.versionId).toBe('')
  })
})
