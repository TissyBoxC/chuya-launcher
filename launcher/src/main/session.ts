import { app, safeStorage } from 'electron'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { AuthSession } from '../shared/types'
import { logLine } from './logger'

const SESSION_FILE = 'session.bin'

export class SessionStore {
  private session: AuthSession | null = null
  private persistent = false
  private readonly filePath = path.join(app.getPath('userData'), SESSION_FILE)

  get(): AuthSession | null {
    return this.session ? structuredClone(this.session) : null
  }

  isPersistent(): boolean {
    return this.persistent
  }

  async load(): Promise<AuthSession | null> {
    try {
      if (!safeStorage.isEncryptionAvailable()) {
        await logLine('session', 'safeStorage is unavailable; persistent login is disabled')
        return null
      }
      const encrypted = await readFile(this.filePath)
      const plaintext = safeStorage.decryptString(encrypted)
      const parsed = JSON.parse(plaintext) as AuthSession
      if (!parsed.sessionToken || !parsed.user?.uuid || !parsed.minecraft?.accessToken) {
        throw new Error('Invalid session payload')
      }
      this.session = parsed
      this.persistent = true
      return this.get()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        await logLine('session', `Unable to restore saved session: ${String(error)}`)
        await this.clear()
      }
      return null
    }
  }

  async save(session: AuthSession): Promise<void> {
    this.session = structuredClone(session)
    if (!safeStorage.isEncryptionAvailable()) {
      this.persistent = false
      await logLine('session', 'safeStorage unavailable; session kept in memory only')
      return
    }

    await mkdir(path.dirname(this.filePath), { recursive: true })
    const encrypted = safeStorage.encryptString(JSON.stringify(session))
    const temporary = `${this.filePath}.tmp`
    await writeFile(temporary, encrypted)
    await rename(temporary, this.filePath)
    this.persistent = true
  }

  async setEphemeral(session: AuthSession): Promise<void> {
    this.session = structuredClone(session)
    this.persistent = false
    try {
      await unlink(this.filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        await logLine('session', `Unable to remove session file: ${String(error)}`)
      }
    }
  }

  async clear(): Promise<void> {
    this.session = null
    this.persistent = false
    try {
      await unlink(this.filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        await logLine('session', `Unable to remove session file: ${String(error)}`)
      }
    }
  }
}
