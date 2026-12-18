import http from 'node:http'
import { z } from 'zod'
import { loadStravaCredentials, type StravaCredentials } from '../config.js'
import { UnauthorizedError } from '../errors.js'
import { SessionStore } from '../session.js'
import {
  applySecurityHeaders,
  sendJson,
  sendRedirect,
  validateRequestSecurity,
} from './response.js'
import { createCorosRegistrationCache, handleAuthRoute } from './routes/auth.js'
import { handleWorkoutRoute } from './routes/workouts.js'
import { serveStaticAsset } from './static.js'

export function createServer(
  stravaClient: StravaCredentials | undefined = loadStravaCredentials(),
) {
  const sessions = new SessionStore()
  const getCorosRegistration = createCorosRegistrationCache()

  const server = http.createServer(async (req, res) => {
    const address = server.address()
    if (!address || typeof address === 'string') {
      res.end()
      return
    }

    const homeOrigin = `http://127.0.0.1:${address.port}`
    applySecurityHeaders(res)

    let url: URL
    try {
      url = new URL(req.url ?? '/', homeOrigin)
    } catch {
      sendJson(res, {}, 400)
      return
    }

    const { pathname, searchParams: query } = url
    const securityErrorStatus = validateRequestSecurity(req, homeOrigin, pathname)
    if (securityErrorStatus !== null) {
      sendJson(res, {}, securityErrorStatus)
      return
    }

    const { key: sessionKey, session, isNew } = sessions.getOrCreate(req.headers.cookie)
    if (isNew) {
      res.setHeader('Set-Cookie', `stride=${sessionKey}; Path=/; HttpOnly; SameSite=Lax`)
    }

    try {
      const authHandled = await handleAuthRoute({
        pathname,
        query,
        homeOrigin,
        sessionKey,
        session,
        sessions,
        stravaClient,
        getCorosRegistration,
        res,
      })
      if (authHandled) return

      const workoutHandled = await handleWorkoutRoute({
        pathname,
        query,
        session,
        stravaClient,
        res,
      })
      if (workoutHandled) return

      await serveStaticAsset(pathname, res)
    } catch (error) {
      if (pathname === '/strava/callback') {
        sendRedirect(res, '/?error=strava')
        return
      }
      if (pathname === '/callback') {
        sendRedirect(res, '/?error=auth')
        return
      }
      if (error instanceof UnauthorizedError) {
        sessions.delete(sessionKey)
        sendJson(res, { error: 'Reconnect to load runs.' }, 401)
        return
      }

      const message =
        error instanceof z.ZodError
          ? 'Unexpected workout data. Try importing a file.'
          : error instanceof Error
            ? error.message
            : 'Workout request failed.'
      sendJson(res, { error: message }, 502)
    }
  })

  server.on('close', () => sessions.dispose())
  return server
}
