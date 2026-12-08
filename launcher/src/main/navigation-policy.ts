export interface MainNavigationPolicy {
  packagedRendererUrl: string
  devServerUrl?: string | null
}

function parseUrl(value: string | null | undefined): URL | null {
  if (!value) {
    return null
  }
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function normalizeFilePath(pathname: string): string {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    // Keep the raw pathname when percent-decoding fails.
  }
  return decoded.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase()
}

function isFileUrlWithoutHost(url: URL): boolean {
  return url.protocol === 'file:' && url.host === ''
}

/**
 * Renderer-initiated navigation may only stay on the exact packaged
 * renderer document or, in development, on the configured Vite origin.
 */
export function isAllowedMainNavigation(
  target: string,
  policy: MainNavigationPolicy
): boolean {
  const url = parseUrl(target)
  if (!url) {
    return false
  }

  const devServer = parseUrl(policy.devServerUrl)
  if (devServer && ['http:', 'https:'].includes(url.protocol) && url.origin === devServer.origin) {
    return true
  }

  if (!isFileUrlWithoutHost(url)) {
    return false
  }
  const packaged = parseUrl(policy.packagedRendererUrl)
  if (!packaged || !isFileUrlWithoutHost(packaged)) {
    return false
  }
  if (url.search) {
    return false
  }
  return normalizeFilePath(url.pathname) === normalizeFilePath(packaged.pathname)
}

export function collectAuthAllowedOrigins(
  candidates: Array<string | null | undefined>
): Set<string> {
  const origins = new Set<string>()
  for (const candidate of candidates) {
    const url = parseUrl(candidate)
    if (url && ['http:', 'https:'].includes(url.protocol)) {
      origins.add(url.origin)
    }
  }
  return origins
}

/**
 * Every navigation and redirect in the skin-site window must stay on one of
 * the administrator-configured HTTP(S) origins.
 */
export function isAllowedAuthNavigation(
  target: string,
  allowedOrigins: ReadonlySet<string>
): boolean {
  const url = parseUrl(target)
  return Boolean(
    url &&
    ['http:', 'https:'].includes(url.protocol) &&
    allowedOrigins.has(url.origin)
  )
}

