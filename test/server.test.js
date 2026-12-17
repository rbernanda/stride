import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from '../dist/server/http.js'
import { records, laps } from '../dist/server/coros.js'
const source =
  '1. Outdoor Run — 2026-01-01\n Location: Hills\n Time Window: startTimestamp=100 | endTimestamp=700\n Distance: 2 km\n LabelId: 123456789123456789 | SportType: 100'
const lap = { distance: 100000, time: 300, avgHr: 145, avgCadence: 176, avgPower: 183, mode: 2 }
test('COROS labels retain integer precision and lap totals are not double counted', () => {
  assert.equal(records(source)[0].labelId, '123456789123456789')
  assert.deepEqual(
    laps({
      lapGroups: [
        { type: -1, laps: [lap] },
        { type: 2, laps: [lap, lap] },
      ],
    }),
    Array(2).fill([1, 300, 145, 176, 183, 2]),
  )
})
test('local OAuth, session isolation, list replacement, lap windows and logout', async (t) => {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const home = 'http://127.0.0.1:' + server.address().port
  const realFetch = globalThis.fetch
  const origin = 'https://mock.coros.com'
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const path = new URL(url).pathname
    if (path.includes('oauth-protected-resource'))
      return Response.json({ resource: origin + '/mcp', authorization_servers: [origin] })
    if (path.includes('oauth-authorization-server'))
      return Response.json({
        registration_endpoint: origin + '/register',
        authorization_endpoint: origin + '/auth',
        token_endpoint: origin + '/token',
      })
    if (path === '/register') return Response.json({ client_id: 'test' })
    if (path === '/token') return Response.json({ access_token: 'synthetic-token' })
    assert.equal(path, '/mcp')
    assert.equal(opts.headers.authorization, 'Bearer synthetic-token')
    const { method, params, id } = JSON.parse(opts.body)
    if (method === 'initialize')
      return Response.json({ id, result: { protocolVersion: '2025-06-18' } })
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    const data = {
      querySportRecords: source,
      queryActivityLapData: { lapGroups: [{ type: 2, laps: [lap] }] },
      queryCustomActivityLapData: { laps: [{ ...lap, distance: 1000 }] },
    }[params.name]
    if (params.name === 'queryCustomActivityLapData')
      assert.equal(params.arguments.startTimestamp, 130)
    return Response.json({ id, result: { content: [{ text: JSON.stringify(data) }] } })
  })
  const get = (path, cookie = '', method = 'GET') =>
    realFetch(home + path, { headers: { cookie, origin: home }, method, redirect: 'manual' })
  assert.equal((await get('/runs')).status, 401)
  for (const path of ['/', '/app.js', '/music.js', '/style.css'])
    assert.equal((await get(path)).status, 200)
  assert.equal((await get('/server/http.js')).status, 404)
  const start = await get('/connect', '', 'POST')
  const cookie = start.headers.get('set-cookie').split(';')[0]
  const auth = new URL((await start.json()).url)
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
  const callback = '/callback?code=test&state=' + auth.searchParams.get('state')
  assert.equal((await get(callback)).headers.get('location'), '/?error=auth')
  assert.equal((await get(callback, cookie)).headers.get('location'), '/')
  const list = async () => (await (await get('/runs?end=2026-01-01', cookie)).json())[0]
  const run = await list()
  assert.equal(run.seconds, 600)
  assert.equal((await get('/laps?index=' + run.index)).status, 401)
  const read = async (suffix) => (await get(suffix, cookie)).json()
  assert.equal((await read('/laps?index=' + run.index))[0][0], 1)
  assert.equal((await read('/window?from=30&to=330&index=' + run.index))[0][0], 1)
  assert.ok((await read('/window?from=30&to=801&index=' + run.index)).error)
  await list()
  assert.ok((await read('/laps?index=' + run.index)).error)
  await get('/logout', cookie, 'POST')
  assert.deepEqual(await read('/status'), { connected: false })
})
test('COROS summaries may omit distance and totals cannot become laps', () => {
  assert.equal(records(source.replace('Distance: 2 km', ''))[0].summary, '')
  assert.throws(() => laps({ lapGroups: [{ type: -1, laps: [lap] }] }))
  assert.throws(() => records('10 records with unexpected format'))
  assert.throws(() => laps({ lapGroups: [{ type: 2, laps: [{ time: '300' }] }] }))
})
test('provider authorization failures are distinct from unavailable data', async (t) => {
  const { provider, Unauthorized } = await import('../dist/server/coros.js')
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  await assert.rejects(provider('https://mock.coros.com/mcp'), Unauthorized)
})
