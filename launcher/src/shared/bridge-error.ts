import type { AppErrorShape } from './types'

/**
 * Electron's contextBridge strips custom properties (like `code` and `details`)
 * from Error instances when they cross the isolated-world boundary. To keep the
 * structured error contract intact we serialize the shape into the message and
 * decode it in the renderer.
 */
export const BRIDGE_ERROR_PREFIX = '__CHUYA_IPC_ERROR__:'

export type BridgeErrorShape = AppErrorShape

export function encodeBridgeError(shape: BridgeErrorShape): string {
  return (
    BRIDGE_ERROR_PREFIX +
    encodeURIComponent(
      JSON.stringify({
        code: shape.code,
        message: shape.message,
        details: shape.details
      })
    )
  )
}

export function decodeBridgeError(error: unknown): BridgeErrorShape | null {
  if (!error || typeof error !== 'object') {
    return null
  }
  const message = (error as { message?: unknown }).message
  if (typeof message !== 'string' || !message.startsWith(BRIDGE_ERROR_PREFIX)) {
    return null
  }
  const payload = message.slice(BRIDGE_ERROR_PREFIX.length)
  try {
    const parsed = JSON.parse(decodeURIComponent(payload)) as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { code?: unknown }).code === 'string' &&
      typeof (parsed as { message?: unknown }).message === 'string'
    ) {
      const shape = parsed as BridgeErrorShape
      return shape
    }
  } catch {
    // Malformed payload falls through to a null result.
  }
  return null
}
