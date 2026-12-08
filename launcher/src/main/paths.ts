import { app } from 'electron'
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { BootstrapProgress } from '../shared/types'
import { logLine } from './logger'
import { materializePayload } from './payload-materializer'

export function getResourceRoot(): string {
  if (app.isPackaged) {
    return process.resourcesPath
  }
  return path.resolve(__dirname, '../../resources')
}

export function getAuthlibInjectorPath(): string {
  return path.join(getResourceRoot(), 'authlib-injector.jar')
}

export function getBrandAsset(name: string): string {
  return path.join(getResourceRoot(), 'brand', name)
}

export function getBundledGameRoot(): string {
  return path.join(getResourceRoot(), 'game', '.minecraft')
}

export function getUserGameRoot(): string {
  return path.join(app.getPath('userData'), 'game', '.minecraft')
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

export async function pathIsDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

export async function directoryHasEntries(target: string): Promise<boolean> {
  try {
    return (await readdir(target)).length > 0
  } catch {
    return false
  }
}

export async function detectGameRoot(): Promise<string | null> {
  const envPath = app.isPackaged
    ? undefined
    : process.env.CHUYA_MINECRAFT_PATH?.trim()
  const candidates = [
    envPath,
    getUserGameRoot(),
    getBundledGameRoot()
  ].filter((value): value is string => Boolean(value))

  for (const candidate of candidates) {
    if (await pathIsDirectory(path.join(candidate, 'versions'))) {
      return path.resolve(candidate)
    }
  }

  return null
}

export async function materializeBundledGame(
  onProgress: (progress: BootstrapProgress) => void
): Promise<string | null> {
  const bundled = getBundledGameRoot()
  if (!(await pathIsDirectory(path.join(bundled, 'versions')))) {
    return null
  }

  const target = getUserGameRoot()
  const marker = path.join(app.getPath('userData'), 'game', '.payload-complete.json')

  try {
    await logLine('bootstrap', `Copying bundled game payload to ${target}`)
    const result = await materializePayload(bundled, target, marker, onProgress)
    if (!result) {
      return null
    }
    await logLine(
      'bootstrap',
      `Payload ready: repaired=${String(result.repaired)} copied=${result.copiedFiles} skipped=${result.skippedFiles} protected=${result.protectedFiles}`
    )
    return target
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await logLine('bootstrap', `Game payload injection failed: ${message}`)
    throw error
  }
}
