import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SERVER_BUNDLE_INTEGRITY_FAILED,
  verifyServerBundle,
  verifyServerLaunchPlan
} from '../src/main/bundle-integrity'
import { AppError } from '../src/main/errors'

const CLARK_JSON = 'versions/Clark/Clark.json'
const CLARK_JAR = 'versions/Clark/Clark.jar'
const GUARD_JAR = 'versions/Clark/mods/chuyaguard-1.0.0.jar'
const CLARK_MODS = 242

interface MarkerFile {
  path: string
  size: number
  sha256: string
}

interface Marker {
  version: number
  fileCount?: number
  totalBytes?: number
  files: MarkerFile[]
}

interface Fixture {
  gameRoot: string
  resourceRoot: string
  markerPath: string
  contents: {
    clarkJson: Buffer
    clarkJar: Buffer
    guard: Buffer
  }
  marker: Marker
}

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-bundle-'))
  temporaryDirectories.push(directory)
  return directory
}

async function write(target: string, content: string | Buffer): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, content)
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

function markerEntry(relativePath: string, content: Buffer): MarkerFile {
  return {
    path: relativePath,
    size: content.length,
    sha256: sha256(content)
  }
}

async function createFixture(): Promise<Fixture> {
  const root = await temporaryDirectory()
  const gameRoot = path.join(root, 'game', '.minecraft')
  const resourceRoot = path.join(root, 'resources')
  const contents = {
    clarkJson: Buffer.from(
      '{"id":"Clark","mainClass":"cpw.mods.bootstraplauncher.BootstrapLauncher"}'
    ),
    clarkJar: Buffer.from('clark client jar bytes for bundle verification'),
    guard: Buffer.from('companion guard bytes for bundle verification')
  }
  const files = [
    markerEntry(CLARK_JSON, contents.clarkJson),
    markerEntry(CLARK_JAR, contents.clarkJar),
    markerEntry(GUARD_JAR, contents.guard)
  ]
  const marker: Marker = {
    version: 3,
    fileCount: files.length,
    totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    files
  }

  await write(
    path.join(gameRoot, ...CLARK_JSON.split('/')),
    contents.clarkJson
  )
  await write(path.join(gameRoot, ...CLARK_JAR.split('/')), contents.clarkJar)
  await write(path.join(gameRoot, ...GUARD_JAR.split('/')), contents.guard)

  const markerPath = path.join(root, 'game', '.payload-complete.json')
  await write(markerPath, JSON.stringify(marker))
  await write(
    path.join(resourceRoot, 'game', 'payload.json'),
    JSON.stringify({
      guardJar: GUARD_JAR,
      guardSha256: sha256(contents.guard),
      clarkMods: CLARK_MODS
    })
  )

  return {
    gameRoot,
    resourceRoot,
    markerPath,
    contents,
    marker
  }
}

async function writeMarker(fixture: Fixture, marker: Marker): Promise<void> {
  await write(fixture.markerPath, JSON.stringify(marker))
}

async function expectBundleFailure(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: 'AppError',
    code: SERVER_BUNDLE_INTEGRITY_FAILED
  })
  await expect(promise).rejects.toBeInstanceOf(AppError)
}

function expectPlanFailure(
  summary: {
    loader: string
    mainClass: string
    modCount: number
  },
  expectedModCount = CLARK_MODS
): void {
  let error: unknown = null
  try {
    verifyServerLaunchPlan(summary, expectedModCount)
  } catch (caught) {
    error = caught
  }
  expect(error).toBeInstanceOf(AppError)
  expect((error as AppError).code).toBe(SERVER_BUNDLE_INTEGRITY_FAILED)
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

describe('pre-launch server bundle integrity', () => {
  it('accepts a v3 completion marker whose critical files match', async () => {
    const fixture = await createFixture()

    const verified = await verifyServerBundle(
      fixture.gameRoot,
      fixture.resourceRoot
    )

    expect(verified.markerVersion).toBe(3)
    expect(verified.markerFileCount).toBe(3)
    expect(verified.payload.guardJar).toBe(GUARD_JAR)
    expect(verified.payload.clarkMods).toBe(CLARK_MODS)
  })

  it('rejects a missing completion marker', async () => {
    const fixture = await createFixture()
    await rm(fixture.markerPath)

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects a fake Clark root with a valid guard JAR but no marker', async () => {
    const fixture = await createFixture()
    await rm(fixture.markerPath)

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects a same-size tampered Clark.json', async () => {
    const fixture = await createFixture()
    const tampered = Buffer.from(fixture.contents.clarkJson)
    tampered[0] = tampered[0] === 0x7b ? 0x5b : 0x7b
    expect(tampered.length).toBe(fixture.contents.clarkJson.length)
    await write(path.join(fixture.gameRoot, ...CLARK_JSON.split('/')), tampered)

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects a same-size tampered Clark.jar', async () => {
    const fixture = await createFixture()
    const tampered = Buffer.from(fixture.contents.clarkJar)
    tampered[0] = tampered[0] === 0x63 ? 0x43 : 0x63
    expect(tampered.length).toBe(fixture.contents.clarkJar.length)
    await write(path.join(fixture.gameRoot, ...CLARK_JAR.split('/')), tampered)

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects a marker that omits a required critical entry', async () => {
    const fixture = await createFixture()
    const marker: Marker = {
      ...fixture.marker,
      files: fixture.marker.files.filter((file) => file.path !== CLARK_JAR)
    }
    marker.fileCount = marker.files.length
    marker.totalBytes = marker.files.reduce((sum, file) => sum + file.size, 0)
    await writeMarker(fixture, marker)

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects an unsupported marker version', async () => {
    const fixture = await createFixture()
    await writeMarker(fixture, { ...fixture.marker, version: 2 })

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects malformed marker JSON', async () => {
    const fixture = await createFixture()
    await write(fixture.markerPath, '{"version":3,')

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })

  it('rejects a marker whose guard entry disagrees with payload.json', async () => {
    const fixture = await createFixture()
    const marker: Marker = {
      ...fixture.marker,
      files: fixture.marker.files.map((file) =>
        file.path === GUARD_JAR
          ? { ...file, sha256: sha256('different guard bytes') }
          : file
      )
    }
    await writeMarker(fixture, marker)

    await expectBundleFailure(
      verifyServerBundle(fixture.gameRoot, fixture.resourceRoot)
    )
  })
})

describe('server launch plan binding', () => {
  it('accepts the NeoForge Clark launch plan summary', () => {
    expect(() =>
      verifyServerLaunchPlan(
        {
          loader: 'NeoForge',
          mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher',
          modCount: CLARK_MODS
        },
        CLARK_MODS
      )
    ).not.toThrow()
  })

  it('rejects a Vanilla launch plan summary', () => {
    expectPlanFailure({
      loader: 'Vanilla',
      mainClass: 'net.minecraft.client.main.Main',
      modCount: 1
    })
  })

  it('rejects a NeoForge plan with the wrong main class', () => {
    expectPlanFailure({
      loader: 'NeoForge',
      mainClass: 'net.minecraft.client.main.Main',
      modCount: CLARK_MODS
    })
  })

  it('rejects a NeoForge plan with the wrong mod count', () => {
    expectPlanFailure({
      loader: 'NeoForge',
      mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher',
      modCount: CLARK_MODS - 1
    })
  })
})
