export function isInvalidSessionError(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return false
  }
  const code = String((error as { code?: unknown }).code ?? '').toUpperCase()
  return (
    code === 'HTTP_401' ||
    code === 'HTTP_403' ||
    code.includes('AUTH_EXPIRED') ||
    code.includes('AUTH_INVALID') ||
    code.includes('INVALID_CREDENTIALS') ||
    code.includes('ACCOUNT_BANNED') ||
    code.includes('ACCOUNT_FORBIDDEN') ||
    code.includes('MC_PROFILE_SELECTION_REQUIRED') ||
    code.includes('SESSION_CORRUPTED') ||
    code.includes('SESSION_REVOKED')
  )
}
