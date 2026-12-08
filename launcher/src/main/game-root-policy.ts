import path from 'node:path'

function resolveComparable(
  target: string,
  platform: NodeJS.Platform
): string {
  const resolver = platform === 'win32' ? path.win32 : path.posix
  const resolved = resolver.resolve(target)
  return platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Identifies installer-managed roots for payload detection and repair. This is
 * not a launch restriction: a user-selected .minecraft directory is allowed as
 * long as it contains a versions directory. Paths are normalized so `.`/`..`,
 * separators, trailing separators, and Windows case differences compare
 * consistently.
 */
export function isManagedGameRoot(
  candidate: string,
  userRoot: string,
  bundledRoot: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  const resolvedCandidate = resolveComparable(candidate, platform)
  return (
    resolvedCandidate === resolveComparable(userRoot, platform) ||
    resolvedCandidate === resolveComparable(bundledRoot, platform)
  )
}
