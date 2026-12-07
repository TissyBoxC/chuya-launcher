import { mkdtemp, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthSession } from '../src/shared/types'

const electronState = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => electronState.userData
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (value: Buffer) => value.toString('utf8')
  }
}))

import { SessionStore } from '../src/main/session'

const temporaryDirectories: string[] = []

function sampleSession(token = 'session-token'): AuthSession {
  return {
    sessionToken: token,
    sessionExpiresAt: '2026-12-31T00:00:00.000Z',
    user: {
      id: '1001',
      uuid: '00000000-0000-0000-0000-000000000001',
      name: 'SproutTester'
    },
    minecraft: {
      accessToken: 'minecraft-access-token',
      clientToken: 'minecraft-client-token',
      uuid: '00000000-0000-0000-0000-000000000001',
      username: 'SproutTester',
      userType: 'mojang'
    },
    backendUrl: 'https://launcher.103-79-184-61.sslip.io'
  }
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

describe('SessionStore', () => {
  it('removes a persisted session.bin when switching to ephemeral login', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'chuya-session-'))
    temporaryDirectories.push(userData)
    electronState.userData = userData

    const store = new SessionStore()
    await store.save(sampleSession())
    const sessionFile = path.join(userData, 'session.bin')
    expect((await stat(sessionFile)).isFile()).toBe(true)

    await store.setEphemeral(sampleSession('ephemeral-token'))

    await expect(stat(sessionFile)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(store.get()?.sessionToken).toBe('ephemeral-token')
    expect(store.isPersistent()).toBe(false)

    const nextLaunch = new SessionStore()
    expect(await nextLaunch.load()).toBeNull()
  })
})
