import type { AuthSession, BootstrapData } from '../shared/types'
import { logLine } from './logger'

const MAX_IMAGE_BYTES = 3 * 1024 * 1024

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) {
    return null
  }

  try {
    const response = await fetch(url, {
      headers: { Accept: 'image/png,image/jpeg,image/webp,image/*' },
      signal: AbortSignal.timeout(5_000)
    })
    if (!response.ok) {
      return null
    }
    const type = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png'
    if (!type.startsWith('image/')) {
      return null
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
      return null
    }
    return `data:${type};base64,${buffer.toString('base64')}`
  } catch {
    return null
  }
}

async function resolveYggdrasilSkin(
  session: AuthSession,
  bootstrap: BootstrapData
): Promise<string | null> {
  const base = bootstrap.auth.yggdrasilBaseUrl.replace(/\/+$/, '')
  if (!base) {
    return null
  }

  try {
    const profileUrl = `${base}/sessionserver/session/minecraft/profile/${session.user.uuid}`
    const response = await fetch(profileUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000)
    })
    if (!response.ok) {
      return null
    }
    const payload = (await response.json()) as {
      properties?: Array<{ name?: string; value?: string }>
    }
    const textureProperty = payload.properties?.find((property) => property.name === 'textures')
    if (!textureProperty?.value) {
      return null
    }
    const decoded = JSON.parse(
      Buffer.from(textureProperty.value, 'base64').toString('utf8')
    ) as {
      textures?: { SKIN?: { url?: string } }
    }
    const skinUrl = decoded.textures?.SKIN?.url
    return skinUrl ? fetchImageAsDataUrl(skinUrl) : null
  } catch {
    return null
  }
}

export async function enrichSessionProfile(
  session: AuthSession,
  bootstrap: BootstrapData
): Promise<AuthSession> {
  if (session.user.skinDataUrl) {
    return session
  }

  let image: string | null = null
  if (session.user.avatarUrl) {
    image = await fetchImageAsDataUrl(session.user.avatarUrl)
  }
  if (!image) {
    image = await resolveYggdrasilSkin(session, bootstrap)
  }

  if (!image) {
    await logLine('profile', `Avatar unavailable for ${session.user.name}`)
    return session
  }

  return {
    ...session,
    user: {
      ...session.user,
      skinDataUrl: image
    }
  }
}
