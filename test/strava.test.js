import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from '../dist/server/http.js'

test('Strava consent, replay protection, token rotation, private lookup, sign-out', async (t) => {
  const server = createServer({ client_id: '42', client_secret: 'fixture-secret' }).listen(
    0,
    '127.0.0.1',
  )
  await once(server, 'listening')
  t.after(() => server.close())
  const home = 'http://127.0.0.1:' + server.address().port
  const local = globalThis.fetch
  let cookie = '',
    refresh = 0,
    revoked = false
  const visit = (path, method = 'GET', session = cookie) =>
    local(home + path, { method, headers: { origin: home, cookie: session }, redirect: 'manual' })
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { pathname, hostname } = new URL(url)
    assert.equal(hostname, 'www.strava.com')
    assert.equal(opts.redirect, 'error')
    if (pathname === '/oauth/token') {
      assert.equal(opts.body.get('client_secret'), 'fixture-secret')
      if (opts.body.get('grant_type') === 'authorization_code') {
        assert.equal(opts.body.get('code'), 'accepted')
        return Response.json({ access_token: 'old', refresh_token: 'refresh-me', expires_at: 1 })
      }
      assert.equal(opts.body.get('refresh_token'), 'refresh-me')
      refresh++
      return Response.json({
        access_token: 'new',
        refresh_token: 'renewed',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      })
    }
    if (pathname === '/oauth/revoke') {
      assert.equal(opts.body.get('token'), 'renewed')
      assert.equal(
        opts.headers.Authorization,
        'Basic ' + Buffer.from('42:fixture-secret').toString('base64'),
      )
      revoked = true
      return new Response(null, { status: 200 })
    }
    assert.equal(opts.headers.Authorization, 'Bearer new')
    const activity = {
      id: 234,
      name: 'River',
      sport_type: 'TrailRun',
      moving_time: 300,
      elapsed_time: 310,
      start_date_local: '2026-01-01T00:00:00Z',
      distance: 1000,
    }
    if (pathname === '/api/v3/athlete/activities')
      return Response.json([activity, { ...activity, sport_type: 'Ride' }])
    if (pathname === '/api/v3/activities/234')
      return Response.json({
        id: 234,
        device_name: 'Garmin',
        laps: [{ ...activity, average_cadence: 90, average_heartrate: 150 }],
      })
    assert.fail('Unexpected endpoint ' + pathname)
  })
  const begin = async () => {
    const r = await visit('/strava/connect', 'POST')
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
    const u = new URL((await r.json()).url)
    assert.equal(u.searchParams.get('redirect_uri'), home + '/strava/callback')
    assert.equal(u.searchParams.get('scope'), 'activity:read')
    assert.ok(!u.href.includes('fixture-secret'))
    return '/strava/callback?code=accepted&state=' + u.searchParams.get('state')
  }
  const denied = await begin()
  assert.equal((await visit(denied)).headers.get('location'), '/?error=strava')
  const callback = (await begin()) + '&scope=read,activity:read'
  assert.equal((await visit(callback, 'GET', '')).headers.get('location'), '/?error=strava')
  assert.equal((await visit(callback)).headers.get('location'), '/')
  assert.equal((await visit(callback)).headers.get('location'), '/?error=strava')
  assert.equal((await visit('/status')).status, 200)
  const runs = await (await visit('/runs?end=2026-01-01')).json()
  assert.equal(refresh, 1)
  assert.equal(runs.length, 1)
  assert.equal(runs[0].source, 'strava')
  assert.equal(runs[0].id, undefined)
  const path = '/laps?index=' + runs[0].index
  assert.equal((await visit(path, 'GET', '')).status, 401)
  assert.equal((await visit('/laps?index=234')).status, 404)
  assert.deepEqual(await (await visit(path)).json(), {
    device: 'Garmin',
    laps: [[1, 300, 150, 180, null, 0]],
  })
  await visit('/logout', 'POST')
  assert.equal(revoked, true)
  assert.equal((await visit(path)).status, 401)
})
