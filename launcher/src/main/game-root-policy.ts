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
 * A packaged launcher may only launch from the installer-managed user game
 * root or the bundled resources game root. Both paths are compared after
 * normalization so `.`/`..`, separators, trailing separators, and Windows
 * case differences cannot smuggle in an arbitrary directory.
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
