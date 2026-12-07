import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { LauncherSettings, LauncherSettingsPatch } from '../shared/types'
import { logLine } from './logger'
import { sanitizeMemoryMb } from './validation'

const SETTINGS_VERSION = 1

interface PersistedSettings {
  version: number
  values: LauncherSettings
}

export function getSystemMemoryMb(): number {
  return Math.floor(os.totalmem() / (1024 * 1024))
}

export function getMemoryCeiling(remoteMax = 32768): number {
  const systemCeiling = Math.floor((getSystemMemoryMb() - 2048) / 512) * 512
  return Math.max(2048, Math.min(remoteMax, systemCeiling, 65536))
}

export function getDefaultMemoryMb(remoteMax = 32768): number {
  const ceiling = getMemoryCeiling(remoteMax)
  const candidate = Math.floor(Math.min(8192, getSystemMemoryMb() * 0.35) / 512) * 512
  return Math.max(2048, Math.min(ceiling, candidate))
}

function defaultSettings(backendUrl: string): LauncherSettings {
  return {
    backendUrl,
    gameRoot: '',
    versionId: process.env.CHUYA_DEFAULT_VERSION ?? 'Clark',
    javaPath: '',
    memoryMb: getDefaultMemoryMb(),
    autoLogin: true,
    closeToTray: false,
    externalLoginSourceUrl: '',
    externalLoginImportedAt: ''
  }
}

function sanitizeSettings(
  input: LauncherSettingsPatch & { backendUrl?: string },
  base: LauncherSettings
): LauncherSettings {
  const merged = { ...base, ...input }
  return {
    backendUrl: base.backendUrl,
    gameRoot: String(merged.gameRoot || '').trim(),
    versionId: String(merged.versionId || base.versionId).trim(),
    javaPath: String(merged.javaPath || '').trim(),
    memoryMb: sanitizeMemoryMb(merged.memoryMb, base.memoryMb),
    autoLogin: Boolean(merged.autoLogin),
    closeToTray: Boolean(merged.closeToTray),
    externalLoginSourceUrl: sanitizeExternalLoginSourceUrl(
      merged.externalLoginSourceUrl
    ),
    externalLoginImportedAt: String(merged.externalLoginImportedAt || '').trim()
  }
}

function sanitizeExternalLoginSourceUrl(value: unknown): string {
  const raw = String(value || '').trim()
  if (!raw) {
    return ''
  }
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' ? raw.replace(/\/+$/, '') : ''
  } catch {
    return ''
  }
}

export class SettingsStore {
  private settings: LauncherSettings
  private readonly filePath: string
  private loaded = false
  private readonly defaultValues: LauncherSettings

  constructor(managedBackendUrl: string) {
    this.filePath = path.join(app.getPath('userData'), 'settings.json')
    this.defaultValues = defaultSettings(managedBackendUrl)
    this.settings = { ...this.defaultValues }
  }

  async load(): Promise<LauncherSettings> {
    if (this.loaded) {
      return this.get()
    }

    let needsBackendMigration = false
    try {
      const raw = await readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedSettings> | LauncherSettings
      if ('values' in parsed && parsed.values) {
        this.settings = sanitizeSettings(parsed.values, this.defaultValues)
        needsBackendMigration =
          String(parsed.values.backendUrl || '') !== this.defaultValues.backendUrl
      } else {
        this.settings = sanitizeSettings(
          parsed as LauncherSettingsPatch & { backendUrl?: string },
          this.defaultValues
        )
        needsBackendMigration =
          String((parsed as LauncherSettings).backendUrl || '') !==
          this.defaultValues.backendUrl
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        await logLine('settings', `Unable to read settings: ${String(error)}`)
      }
      this.settings = { ...this.defaultValues }
    }

    this.loaded = true
    if (needsBackendMigration) {
      await this.persist()
    }
    return this.get()
  }

  get(): LauncherSettings {
    return { ...this.settings }
  }

  async update(patch: LauncherSettingsPatch): Promise<LauncherSettings> {
    if (!this.loaded) {
      await this.load()
    }
    this.settings = sanitizeSettings(patch, this.settings)
    await this.persist()
    return this.get()
  }

  async persist(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true })
    const payload: PersistedSettings = {
      version: SETTINGS_VERSION,
      values: this.settings
    }
    const temporary = `${this.filePath}.tmp`
    await writeFile(temporary, JSON.stringify(payload, null, 2), 'utf8')
    await rename(temporary, this.filePath)
  }
}
