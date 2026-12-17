import http from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { trust, provider, setup, tool, records, laps } from './coros.js'
export function createServer() {
  const sessions = new Map(),
    rand = () => randomBytes(32).toString('base64url')
  let registration
  const cleanup = setInterval(() => {
    for (const [key, s] of sessions) if (Date.now() - s.at > 3600000) sessions.delete(key)
  }, 60000).unref()
  const server = http.createServer(async (req, res) => {
    const home = 'http://127.0.0.1:' + server.address().port,
      redirect_uri = home + '/callback'
    const json = (obj, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(obj))
    }
    const go = (url) => {
      res.writeHead(302, { location: url })
      res.end()
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (
      req.headers.host !== new URL(home).host ||
      (req.headers.origin && req.headers.origin !== home)
    )
      return json({}, 403)
    const { pathname: p, searchParams: q } = new URL(req.url, home)
    let key = req.headers.cookie?.match(/(?:^|; )stride=([\w-]+)/)?.[1],
      s = sessions.get(key)
    if (s && Date.now() - s.at > 3600000) {
      sessions.delete(key)
      s = null
    }
    if (!s) {
      key = rand()
      s = { n: 0 }
      sessions.set(key, s)
      res.setHeader('Set-Cookie', 'stride=' + key + '; Path=/; HttpOnly; SameSite=Lax')
    }
    s.at = Date.now()
    try {
      if (p === '/connect' && req.method === 'POST' && req.headers.origin === home) {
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
              code: q.get('code'),
              code_verifier: s.verifier,
              resource,
            }),
          })
        ).json()
        if (!token.access_token) throw Error('Missing access token')
        delete s.verifier
        s.token = token.access_token
        s.protocol = s.sid = null
        return go('/')
      }
      if (p === '/status') return json({ connected: !!s.token })
      if (p === '/logout' && req.method === 'POST' && req.headers.origin === home) {
        sessions.delete(key)
        return json({})
      }
      if (p === '/runs' || p === '/laps' || p === '/window') {
        if (!s.token) return json({ error: 'Connect COROS again to load runs.' }, 401)
        if (p === '/runs') {
          const end = new Date(q.get('end') + 'T12:00:00Z'),
            start = new Date(+end - 29 * 86400000)
          const fmt = (d) => d.toISOString().slice(0, 10).replaceAll('-', '')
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
        const run = s.list?.get(q.get('index'))
        if (!run) throw Error('Reload your run list.')
        if (p === '/window') {
          const lo = Number(q.get('from')),
            hi = Number(q.get('to'))
          if (
            !Number.isInteger(lo) ||
            !Number.isInteger(hi) ||
            !(lo >= 0 && hi > lo && hi <= run.end - run.start)
          )
            throw Error('Use a time range within this run.')
          const data = await tool(s, 'queryCustomActivityLapData', {
            labelId: run.labelId,
            sportType: run.sportType,
            startTimestamp: run.start + lo,
            endTimestamp: run.start + hi,
          })
          if (!data.laps?.length) throw Error('No data in this range.')
          return json(
            data.laps.map((l) => [
              l.distance / 1000 || 0,
              l.time,
              l.avgHr,
              l.avgCadence,
              l.avgPower,
              0,
            ]),
          )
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
      else if (p === '/style.css') res.setHeader('Content-Type', 'text/css')
      else if (/^\/(app|music|arrangement|render)\.js$/.test(p))
        res.setHeader('Content-Type', 'text/javascript')
      else if (/^\/(hey|run|go|push|move|fast)\.wav$/.test(p))
        res.setHeader('Content-Type', 'audio/wav')
      else return json({}, 404)
      res.end(
        await readFile(new URL('../client' + (p === '/' ? '/index.html' : p), import.meta.url)),
      )
    } catch (e) {
      if (p === '/callback') return go('/?error=auth')
      json({ error: e.message }, 502)
    }
  })

  server.on('close', () => clearInterval(cleanup))
  return server
}
