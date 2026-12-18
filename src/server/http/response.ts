import type { IncomingMessage, ServerResponse } from 'node:http'
import { CONTENT_SECURITY_POLICY } from '../config.js'

const POST_ONLY_PATHS = new Set(['/connect', '/strava/connect', '/logout'])

export function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY)
}

export function sendJson(res: ServerResponse, payload: unknown, status = 200): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(payload))
}

export function sendRedirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { location })
  res.end()
}

export function validateRequestSecurity(
  req: IncomingMessage,
  homeOrigin: string,
  pathname: string,
): number | null {
  const expectedHost = new URL(homeOrigin).host
  if (req.headers.host !== expectedHost) return 403
  if (req.headers.origin && req.headers.origin !== homeOrigin) return 403

  if (POST_ONLY_PATHS.has(pathname)) {
    if (req.method !== 'POST') return 405
    if (req.headers.origin !== homeOrigin) return 403
  } else if (req.method !== 'GET') {
    return 405
  }

  return null
}
