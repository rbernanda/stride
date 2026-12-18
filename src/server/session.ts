import { randomBytes } from 'node:crypto'
import { SESSION_CLEANUP_INTERVAL_MS, SESSION_TTL_MS } from './config.js'
import type { CorosSessionState } from './providers/coros/index.js'
import type { StravaAccount } from './providers/strava/index.js'

export interface PendingOAuthState {
  state: string
  started: number
}

export interface LocalSession extends CorosSessionState {
  at: number
  strava?: StravaAccount
  pending?: PendingOAuthState
}

export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

export class SessionStore {
  private readonly sessions = new Map<string, LocalSession>()
  private readonly cleanupTimer: NodeJS.Timeout

  constructor(private readonly ttlMs = SESSION_TTL_MS) {
    this.cleanupTimer = setInterval(() => {
      const now = Date.now()
      for (const [key, session] of this.sessions) {
        if (now - session.at > this.ttlMs) this.sessions.delete(key)
      }
    }, SESSION_CLEANUP_INTERVAL_MS).unref()
  }

  getOrCreate(cookieHeader: string | undefined): {
    key: string
    session: LocalSession
    isNew: boolean
  } {
    const existingKey = cookieHeader?.match(/(?:^|; )stride=([\w-]+)/)?.[1] ?? ''
    let session = existingKey ? this.sessions.get(existingKey) : undefined

    if (session && Date.now() - session.at > this.ttlMs) {
      this.sessions.delete(existingKey)
      session = undefined
    }

    if (session) {
      session.at = Date.now()
      return { key: existingKey, session, isNew: false }
    }

    const newKey = generateToken()
    const newSession: LocalSession = { n: 0, at: Date.now() }
    this.sessions.set(newKey, newSession)
    return { key: newKey, session: newSession, isNew: true }
  }

  delete(key: string): void {
    this.sessions.delete(key)
  }

  dispose(): void {
    clearInterval(this.cleanupTimer)
  }
}
