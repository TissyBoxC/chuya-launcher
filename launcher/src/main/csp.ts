/**
 * The production renderer must never be allowed to reach a local dev server.
 * Vite's HMR websocket is only needed while running `electron-vite dev`.
 */
export function buildContentSecurityPolicy(development: boolean): string {
  const directives = [
    "default-src 'self'",
    development ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    development
      ? "connect-src 'self' ws://localhost:* ws://127.0.0.1:* http://localhost:* http://127.0.0.1:*"
      : "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'"
  ]
  return directives.join('; ')
}

