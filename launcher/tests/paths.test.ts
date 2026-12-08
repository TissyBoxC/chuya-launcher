import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => process.env.TEMP ?? 'C:\\Temp',
    getAppPath: () => process.cwd()
  }
}))

const { pathExists, pathIsDirectory } = await import('../src/main/paths')

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-paths-'))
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

describe('path type checks', () => {
  it('rejects a versions entry that is a regular file', async () => {
    const root = await temporaryDirectory()
    const versionsFile = path.join(root, 'versions')
    await writeFile(versionsFile, 'not a directory', 'utf8')

    expect(await pathExists(versionsFile)).toBe(true)
    expect(await pathIsDirectory(versionsFile)).toBe(false)
    expect(await pathIsDirectory(path.join(root, 'missing'))).toBe(false)
  })

  it('accepts an actual directory', async () => {
    const root = await temporaryDirectory()
    expect(await pathIsDirectory(root)).toBe(true)
  })
})
