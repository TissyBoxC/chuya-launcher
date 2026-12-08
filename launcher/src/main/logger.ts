import { app } from 'electron'
import { appendFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const SECRET_KEY_NAMES = [
  'access[_-]?token',
  'refresh[_-]?token',
  'session[_-]?token',
  'client[_-]?token',
  'id[_-]?token',
  'client[_-]?secret',
  'password',
  'passwd',
  'pwd',
  'secret'
].join('|')

const SECRET_VALUE = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&#}]+`

const REDACTION_RULES: Array<[RegExp, string | ((match: string, prefix: string, value: string) => string)]> = [
  [
    new RegExp(
      String.raw`((?<![A-Za-z0-9_])(?:"(?:${SECRET_KEY_NAMES})"|'(?:${SECRET_KEY_NAMES})'|(?:${SECRET_KEY_NAMES})(?![A-Za-z0-9_]))\s*[=:]\s*)(${SECRET_VALUE})`,
      'gi'
    ),
    (_match: string, prefix: string, value: string) => {
      const quote = value.startsWith('"') ? '"' : value.startsWith("'") ? "'" : ''
      return `${prefix}${quote}[REDACTED]${quote}`
    }
  ],
  [
    /(authorization["']?\s*[=:]\s*["']?Bearer\s+)([^"'\s,;&#}]+)/gi,
    '$1[REDACTED]'
  ],
  [
    /(--(?:access|refresh|session|client)[_-]?token\s+)(\S+)/gi,
    '$1[REDACTED]'
  ],
  [/(--password\s+)(\S+)/gi, '$1[REDACTED]']
]

export function redact(text: string): string {
  return REDACTION_RULES.reduce((result, [pattern, replacement]) => {
    if (typeof replacement === 'function') {
      return result.replace(pattern, replacement)
    }
    return result.replace(pattern, replacement)
  }, text)
}

export function getLogDirectory(): string {
  return path.join(app.getPath('userData'), 'logs')
}

async function ensureLogDirectory(): Promise<void> {
  await mkdir(getLogDirectory(), { recursive: true })
}

export async function logLine(scope: string, message: string): Promise<void> {
  try {
    await ensureLogDirectory()
    const file = path.join(getLogDirectory(), 'launcher.log')
    const timestamp = new Date().toISOString()
    await appendFile(file, `[${timestamp}] [${scope}] ${redact(message)}\n`, 'utf8')
  } catch {
    // Logging must never make the launcher unusable.
  }
}

export async function createGameLog(versionId: string): Promise<string> {
  await ensureLogDirectory()
  const safeVersion = versionId.replace(/[^a-zA-Z0-9._-]/g, '_')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = path.join(getLogDirectory(), `game-${safeVersion}-${stamp}.log`)
  await writeFile(file, '', 'utf8')
  return file
}

export async function appendGameLog(file: string, chunk: string): Promise<void> {
  try {
    await appendFile(file, redact(chunk), 'utf8')
  } catch {
    // Ignore log write failures while Minecraft is running.
  }
}

export async function findLatestGameLog(): Promise<string | null> {
  try {
    const entries = await readdir(getLogDirectory(), { withFileTypes: true })
    const candidates = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && entry.name.startsWith('game-') && entry.name.endsWith('.log'))
        .map(async (entry) => {
          const fullPath = path.join(getLogDirectory(), entry.name)
          const info = await stat(fullPath)
          return { fullPath, modified: info.mtimeMs }
        })
    )

    candidates.sort((a, b) => b.modified - a.modified)
    return candidates[0]?.fullPath ?? null
  } catch {
    return null
  }
}

export async function readLatestGameLog(maxLines = 120): Promise<string> {
  const latest = await findLatestGameLog()
  if (!latest) {
    return ''
  }

  try {
    const content = await readFile(latest, 'utf8')
    return content.split(/\r?\n/).slice(-Math.max(1, maxLines)).join('\n')
  } catch {
    return ''
  }
}
