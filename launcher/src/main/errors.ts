import type { AppErrorShape } from '../shared/types'

export class AppError extends Error {
  readonly code: string
  readonly details?: unknown

  constructor(code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.details = details
  }
}

export function toAppError(error: unknown, fallbackCode = 'UNKNOWN_ERROR'): AppError {
  if (error instanceof AppError) {
    return error
  }

  if (error instanceof Error) {
    const maybeCode = (error as Error & { code?: string }).code
    return new AppError(maybeCode ?? fallbackCode, error.message)
  }

  return new AppError(fallbackCode, String(error))
}

export function toErrorShape(error: unknown): AppErrorShape {
  const appError = toAppError(error)
  return {
    code: appError.code,
    message: appError.message,
    details: appError.details
  }
}
