export const DEFAULT_PORT = 4380
export const SESSION_TTL_MS = 3_600_000
export const SESSION_CLEANUP_INTERVAL_MS = 60_000
export const OAUTH_STATE_TTL_MS = 600_000

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"

export interface StravaCredentials {
  client_id: string
  client_secret: string
}

export function loadStravaCredentials(
  env: NodeJS.ProcessEnv = process.env,
): StravaCredentials | undefined {
  const { STRAVA_CLIENT_ID: client_id, STRAVA_CLIENT_SECRET: client_secret } = env
  if (client_id && /^\d+$/.test(client_id) && client_secret) {
    return { client_id, client_secret }
  }
  return undefined
}

export function parsePort(rawPort: string | undefined): number {
  const port = Number(rawPort || DEFAULT_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be between 1 and 65535')
  }
  return port
}
