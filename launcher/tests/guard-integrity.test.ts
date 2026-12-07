import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AppError } from '../src/main/errors'
import { verifyCompanionGuard } from '../src/main/guard-integrity'

const temporaryDirectories: string[] = []
const GUARD_PATH = 'versions/Clark/mods/chuyaguard-1.0.0.jar'

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chuya-guard-'))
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

interface GuardFixture {
  gameRoot: string
  resourceRoot: string
  guardBytes: Buffer
}

async function createFixture(
  markerGuardJar = GUARD_PATH,
  guardSha256?: string
): Promise<GuardFixture> {
  const root = await temporaryDirectory()
  const gameRoot = path.join(root, 'game')
  const resourceRoot = path.join(root, 'resources')
  const guardBytes = Buffer.from('real companion guard bytes')
  await write(path.join(gameRoot, ...GUARD_PATH.split('/')), guardBytes)
  await write(
    path.join(resourceRoot, 'game', 'payload.json'),
    JSON.stringify({
      guardJar: markerGuardJar,
      guardSha256: guardSha256 ?? sha256(guardBytes)
    })
  )
  return { gameRoot, resourceRoot, guardBytes }
}

async function expectGuardFailure(promise: Promise<void>): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: 'AppError',
    code: 'GUARD_INTEGRITY_FAILED',
    message: '初芽进服守卫校验失败，已拒绝启动。请重启启动器修复游戏文件。'
  })
  await expect(promise).rejects.toBeInstanceOf(AppError)
}

async function expectVersionMismatch(
  promise: Promise<void>,
  expectedVersionFolder: string
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: 'AppError',
    code: 'GUARD_INTEGRITY_FAILED',
    message: `所选版本不包含初芽进服守卫，仅初芽服务器实例 ${expectedVersionFolder} 可启动`
  })
  await expect(promise).rejects.toBeInstanceOf(AppError)
}

async function createVersionFolder(
  fixture: GuardFixture,
  folderName: string
): Promise<void> {
  await write(
    path.join(fixture.gameRoot, 'versions', folderName, `${folderName}.json`),
    '{}'
  )
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

describe('companion guard integrity', () => {
  it('accepts the Clark server instance with one matching guard', async () => {
    const fixture = await createFixture(GUARD_PATH, sha256('real companion guard bytes').toUpperCase())

    await expect(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, 'Clark')
    ).resolves.toBeUndefined()
  })

  it('rejects 1.21.1 even when a valid Clark guard exists', async () => {
    const fixture = await createFixture()
    await createVersionFolder(fixture, '1.21.1')

    await expectVersionMismatch(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, '1.21.1'),
      'Clark'
    )
  })

  it('rejects neoforge-21.1.268 even when a valid Clark guard exists', async () => {
    const fixture = await createFixture()
    await createVersionFolder(fixture, 'neoforge-21.1.268')

    await expectVersionMismatch(
      verifyCompanionGuard(
        fixture.gameRoot,
        fixture.resourceRoot,
        'neoforge-21.1.268'
      ),
      'Clark'
    )
  })

  it('rejects a missing guard', async () => {
    const fixture = await createFixture()
    await rm(path.join(fixture.gameRoot, ...GUARD_PATH.split('/')))

    await expectGuardFailure(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, 'Clark')
    )
  })

  it('rejects tampered guard bytes', async () => {
    const fixture = await createFixture()
    await write(
      path.join(fixture.gameRoot, ...GUARD_PATH.split('/')),
      Buffer.from('tampered companion guard bytes')
    )

    await expectGuardFailure(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, 'Clark')
    )
  })

  it('rejects a duplicate guard in another version', async () => {
    const fixture = await createFixture()
    await write(
      path.join(
        fixture.gameRoot,
        'versions',
        'Other',
        'mods',
        'chuyaguard-copy.jar'
      ),
      fixture.guardBytes
    )

    await expectGuardFailure(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, 'Clark')
    )
  })

  it.each([
    ['absolute POSIX path', '/versions/Clark/mods/chuyaguard-1.0.0.jar'],
    ['absolute Windows path', 'C:/versions/Clark/mods/chuyaguard-1.0.0.jar'],
    ['parent traversal', 'versions/../Clark/mods/chuyaguard-1.0.0.jar'],
    ['backslash escape', 'versions\\Clark\\mods\\chuyaguard-1.0.0.jar']
  ])('rejects %s in guardJar', async (_label, guardJar) => {
    const fixture = await createFixture(guardJar)

    await expectGuardFailure(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, 'Clark')
    )
  })

  it.each([
    ['malformed JSON', '{"guardJar":'],
    ['invalid hash', JSON.stringify({ guardJar: GUARD_PATH, guardSha256: 'abc' })],
    ['missing guardJar', JSON.stringify({ guardSha256: sha256('x') })],
    ['non-object payload', '[]']
  ])('fails closed for %s', async (_label, payload) => {
    const fixture = await createFixture()
    await write(
      path.join(fixture.resourceRoot, 'game', 'payload.json'),
      payload
    )

    await expectGuardFailure(
      verifyCompanionGuard(fixture.gameRoot, fixture.resourceRoot, 'Clark')
    )
  })
})
