import * as strava from './strava.js'
import { z } from 'zod'
import http from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  windowLaps,
  Unauthorized,
  type Session,
  type Config,
  trust,
  provider,
  setup,
  tool,
  records,
  laps,
} from './coros.js'
type LocalSession = Session & {
  strava?: strava.Account
  pending?: { state: string; started: number }
}
export function createServer(client = strava.credentials()) {
  const sessions = new Map<string, LocalSession>(),
    rand = () => randomBytes(32).toString('base64url')
  let registration: Config | undefined
  const cleanup = setInterval(() => {
    for (const [key, s] of sessions) if (Date.now() - s.at > 3600000) sessions.delete(key)
  }, 60000).unref()
  const server = http.createServer(async (req, res) => {
    const address = server.address()
    if (!address || typeof address === 'string') return res.end()
    const home = 'http://127.0.0.1:' + address.port,
      redirect_uri = home + '/callback'
    const json = (obj: unknown, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(obj))
    }
    const go = (url: string) => {
      res.writeHead(302, { location: url })
      res.end()
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (
      req.headers.host !== new URL(home).host ||
      (req.headers.origin && req.headers.origin !== home)
    )
      return json({}, 403)
    let url: URL
    try {
      url = new URL(req.url ?? '/', home)
    } catch {
      return json({}, 400)
    }
    const { pathname: p, searchParams: q } = url
    if (['/connect', '/strava/connect', '/logout'].includes(p)) {
      if (req.method !== 'POST') return json({}, 405)
      if (req.headers.origin !== home) return json({}, 403)
    } else if (req.method !== 'GET') return json({}, 405)
    let key = req.headers.cookie?.match(/(?:^|; )stride=([\w-]+)/)?.[1] ?? '',
      s = key ? sessions.get(key) : undefined
    if (s && Date.now() - s.at > 3600000) {
      sessions.delete(key)
      s = undefined
    }
    if (!s) {
      key = rand()
      s = { n: 0, at: Date.now() }
      sessions.set(key, s)
      res.setHeader('Set-Cookie', 'stride=' + key + '; Path=/; HttpOnly; SameSite=Lax')
    }
    s.at = Date.now()
    try {
      if (p === '/strava/connect') {
        if (!client) return json({ error: 'Configure Strava in .env and restart Stride.' }, 503)
        if (s.token || s.strava)
          return json({ error: 'Disconnect your current account first.' }, 409)
        delete s.state
        s.pending = { state: rand(), started: Date.now() }
        return json({ url: strava.authorize(client, home, s.pending.state) })
      }
      if (p === '/strava/callback') {
        const code = q.get('code')
        if (!client || !s.pending || s.pending.state !== q.get('state')) return go('/?error=strava')
        const { started } = s.pending
        delete s.pending
        if (
          !code ||
          q.has('error') ||
          Date.now() - started > 600000 ||
          !q.get('scope')?.split(/[, ]/).includes('activity:read')
        )
          return go('/?error=strava')
        s.strava = await strava.connect(client, code)
        return go('/')
      }
      if (p === '/connect') {
        if (s.strava) return json({ error: 'Disconnect Strava first.' }, 409)
        delete s.pending
        const config = (registration ??= await setup(redirect_uri))
        s.config = config
        s.state = rand()
        s.verifier = rand()
        s.started = Date.now()
        const query = new URLSearchParams({
          client_id: config.id,
          redirect_uri,
          response_type: 'code',
          scope: 'mcp.tools',
          state: s.state,
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(s.verifier).digest('base64url'),
          resource: config.resource,
        })
        return json({ url: trust(config.auth.authorization_endpoint) + '?' + query })
      }
      if (p === '/callback') {
        if (
          !s.config ||
          !s.verifier ||
          !s.started ||
          !s.state ||
          s.state !== q.get('state') ||
          Date.now() - s.started > 600000 ||
          !q.get('code')
        )
          return go('/?error=auth')
        delete s.state
        const { auth, id, resource } = s.config
        const token = await (
          await provider(auth.token_endpoint, {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: id,
              redirect_uri,
              code: q.get('code')!,
              code_verifier: s.verifier,
              resource,
            }),
          })
        ).json()
        if (!token.access_token) throw Error('Missing access token')
        delete s.verifier
        s.token = z.string().min(1).parse(token.access_token)
        delete s.list
        s.protocol = s.sid = null
        return go('/')
      }
      if (p === '/status')
        return json({
          connected: !!s.token || !!s.strava,
          ...(client ? { stravaEnabled: true, stravaConnected: !!s.strava } : {}),
        })
      if (p === '/logout') {
        if (client && s.strava) await strava.disconnect(client, s.strava)
        sessions.delete(key)
        return json({})
      }
      if (p === '/runs' || p === '/laps' || p === '/window') {
        if (client && s.strava) {
          if (p === '/runs') {
            const end = z.iso.date().safeParse(q.get('end'))
            if (!end.success) return json({ error: 'Choose a valid end date.' }, 400)
            return json(await strava.activities(client, s.strava, end.data))
          }
          if (p === '/window') return json({ error: 'Time windows require COROS.' }, 400)
          const result = await strava.laps(client, s.strava, q.get('index') ?? '')
          return result ? json(result) : json({ error: 'Reload your run list.' }, 404)
        }
        if (!s.token) return json({ error: 'Connect COROS again to load runs.' }, 401)
        if (p === '/runs') {
          if (!z.iso.date().safeParse(q.get('end')).success)
            return json({ error: 'Choose a valid end date.' }, 400)
          const end = new Date(q.get('end') + 'T12:00:00Z'),
            start = new Date(+end - 29 * 86400000)
          const fmt = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '')
          const runs = records(
            await tool(s, 'querySportRecords', {
              startDate: fmt(start),
              endDate: fmt(end),
              sportTypeCodes: [100, 101, 102, 103],
              limit: 50,
            }),
          )
          // Do not allow a second tab's date selection to silently change the first tab's run.
          s.list = new Map(runs.map((run) => [rand(), run]))
          return json(
            Array.from(s.list, ([index, { name, date, summary, start, end }]) => ({
              name,
              date,
              summary,
              index,
              seconds: end - start,
            })),
          )
        }
        const run = s.list?.get(q.get('index') ?? '')
        if (!run) return json({ error: 'Reload your run list.' }, 404)
        if (p === '/window') {
          const lo = Number(q.get('from')),
            hi = Number(q.get('to'))
          if (
            !q.get('from') ||
            !Number.isInteger(lo) ||
            !Number.isInteger(hi) ||
            !(lo >= 0 && hi > lo && hi <= run.end - run.start)
          )
            return json({ error: 'Use a time range within this run.' }, 400)
          const data = await tool(s, 'queryCustomActivityLapData', {
            labelId: run.labelId,
            sportType: run.sportType,
            startTimestamp: run.start + lo,
            endTimestamp: run.start + hi,
          })
          return json(windowLaps(data))
        }
        return json(
          laps(
            await tool(s, 'queryActivityLapData', {
              labelId: run.labelId,
              sportType: run.sportType,
            }),
          ),
        )
      }
      if (p === '/') res.setHeader('Content-Type', 'text/html; charset=utf-8')
      else if (p === '/THIRD_PARTY_NOTICES.txt')
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      else if (p === '/style.css') res.setHeader('Content-Type', 'text/css')
      else if (/^\/(app|music|chunk-[A-Z0-9]+|imports-[A-Z0-9]+|fit-parser-[A-Z0-9]+)\.js$/.test(p))
        res.setHeader('Content-Type', 'text/javascript')
      else return json({}, 404)
      res.end(
        await readFile(new URL(p === '/' ? '../client/index.html' : '../web' + p, import.meta.url)),
      )
    } catch (e) {
      if (p === '/strava/callback') return go('/?error=strava')
      if (p === '/callback') return go('/?error=auth')
      if (e instanceof Unauthorized) {
        sessions.delete(key)
        return json({ error: 'Reconnect to load runs.' }, 401)
      }
      json(
        {
          error:
            e instanceof z.ZodError
              ? 'Unexpected workout data. Try importing a file.'
              : e instanceof Error
                ? e.message
                : 'Workout request failed.',
        },
        502,
      )
    }
  })

  server.on('close', () => clearInterval(cleanup))
  return server
}
