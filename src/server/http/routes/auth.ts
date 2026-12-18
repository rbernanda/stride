import type { ServerResponse } from 'node:http'
import { OAUTH_STATE_TTL_MS, type StravaCredentials } from '../../config.js'
import {
  buildCorosAuthorizeUrl,
  exchangeCorosCode,
  registerCorosClient,
  type CorosClientConfig,
} from '../../providers/coros/index.js'
import {
  buildStravaAuthorizeUrl,
  connectStravaAccount,
  disconnectStravaAccount,
} from '../../providers/strava/index.js'
import { generateToken, type LocalSession, type SessionStore } from '../../session.js'
import { sendJson, sendRedirect } from '../response.js'

export interface AuthRouteContext {
  pathname: string
  query: URLSearchParams
  homeOrigin: string
  sessionKey: string
  session: LocalSession
  sessions: SessionStore
  stravaClient: StravaCredentials | undefined
  getCorosRegistration: (redirectUri: string) => Promise<CorosClientConfig>
  res: ServerResponse
}

export async function handleAuthRoute(ctx: AuthRouteContext): Promise<boolean> {
  const { pathname, query, homeOrigin, sessionKey, session, sessions, stravaClient, res } = ctx
  const corosRedirectUri = `${homeOrigin}/callback`

  if (pathname === '/strava/connect') {
    if (!stravaClient) {
      sendJson(res, { error: 'Configure Strava in .env and restart Stride.' }, 503)
      return true
    }
    if (session.token || session.strava) {
      sendJson(res, { error: 'Disconnect your current account first.' }, 409)
      return true
    }
    delete session.state
    session.pending = { state: generateToken(), started: Date.now() }
    sendJson(res, {
      url: buildStravaAuthorizeUrl(stravaClient, homeOrigin, session.pending.state),
    })
    return true
  }

  if (pathname === '/strava/callback') {
    const code = query.get('code')
    if (!stravaClient || !session.pending || session.pending.state !== query.get('state')) {
      sendRedirect(res, '/?error=strava')
      return true
    }
    const { started } = session.pending
    delete session.pending

    const hasReadScope = query.get('scope')?.split(/[, ]/).includes('activity:read')
    if (!code || query.has('error') || Date.now() - started > OAUTH_STATE_TTL_MS || !hasReadScope) {
      sendRedirect(res, '/?error=strava')
      return true
    }

    session.strava = await connectStravaAccount(stravaClient, code)
    sendRedirect(res, '/')
    return true
  }

  if (pathname === '/connect') {
    if (session.strava) {
      sendJson(res, { error: 'Disconnect Strava first.' }, 409)
      return true
    }
    delete session.pending
    const config = await ctx.getCorosRegistration(corosRedirectUri)
    session.config = config
    session.state = generateToken()
    session.verifier = generateToken()
    session.started = Date.now()
    sendJson(res, {
      url: buildCorosAuthorizeUrl(config, corosRedirectUri, session.state, session.verifier),
    })
    return true
  }

  if (pathname === '/callback') {
    const code = query.get('code')
    const isExpired = !session.started || Date.now() - session.started > OAUTH_STATE_TTL_MS
    if (
      !session.config ||
      !session.verifier ||
      !session.state ||
      session.state !== query.get('state') ||
      isExpired ||
      !code
    ) {
      sendRedirect(res, '/?error=auth')
      return true
    }

    delete session.state
    const verifier = session.verifier
    const token = await exchangeCorosCode(session.config, corosRedirectUri, code, verifier)
    delete session.verifier
    session.token = token
    delete session.list
    session.protocol = null
    session.sid = null
    sendRedirect(res, '/')
    return true
  }

  if (pathname === '/status') {
    sendJson(res, {
      connected: Boolean(session.token || session.strava),
      ...(stravaClient ? { stravaEnabled: true, stravaConnected: Boolean(session.strava) } : {}),
    })
    return true
  }

  if (pathname === '/logout') {
    if (stravaClient && session.strava) {
      await disconnectStravaAccount(stravaClient, session.strava)
    }
    sessions.delete(sessionKey)
    sendJson(res, {})
    return true
  }

  return false
}

export function createCorosRegistrationCache() {
  let cached: CorosClientConfig | undefined
  return async (redirectUri: string): Promise<CorosClientConfig> => {
    cached ??= await registerCorosClient(redirectUri)
    return cached
  }
}
