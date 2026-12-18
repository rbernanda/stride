import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { UnauthorizedError } from '../../dist/server/errors.js'
import { createServer } from '../../dist/server/http/server.js'
import {
  assertTrustedCorosUrl,
  corosFetch,
  parseCorosLaps,
  parseCorosRecords,
} from '../../dist/server/providers/coros/index.js'

const sampleRecordsText =
  '1. Outdoor Run — 2026-01-01\n Location: Hills\n Time Window: startTimestamp=100 | endTimestamp=700\n Distance: 2 km\n LabelId: 123456789123456789 | SportType: 100'
const sampleLap = {
  distance: 100_000,
  time: 300,
  avgHr: 145,
  avgCadence: 176,
  avgPower: 183,
  mode: 2,
}

test('COROS labels retain integer precision and lap totals are not double counted', () => {
  assert.equal(parseCorosRecords(sampleRecordsText)[0].labelId, '123456789123456789')
  assert.deepEqual(
    parseCorosLaps({
      lapGroups: [
        { type: -1, laps: [sampleLap] },
        { type: 2, laps: [sampleLap, sampleLap] },
      ],
    }),
    Array(2).fill([1, 300, 145, 176, 183, 2]),
  )
})

test('local OAuth, session isolation, list replacement, lap windows and logout', async (t) => {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())

  const { port } = server.address() as AddressInfo
  const home = `http://127.0.0.1:${port}`
  const realFetch = globalThis.fetch
  const origin = 'https://mock.coros.com'

  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, opts?: RequestInit) => {
    const path = new URL(String(input)).pathname
    if (path.includes('oauth-protected-resource')) {
      return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin] })
    }
    if (path.includes('oauth-authorization-server')) {
      return Response.json({
        registration_endpoint: `${origin}/register`,
        authorization_endpoint: `${origin}/auth`,
        token_endpoint: `${origin}/token`,
      })
    }
    if (path === '/register') return Response.json({ client_id: 'test' })
    if (path === '/token') return Response.json({ access_token: 'synthetic-token' })

    assert.equal(path, '/mcp')
    assert.equal((opts?.headers as Record<string, string>)?.authorization, 'Bearer synthetic-token')
    const { method, params, id } = JSON.parse(String(opts?.body)) as {
      method: string
      params: { name: string; arguments: Record<string, unknown> }
      id: number
    }
    if (method === 'initialize') {
      return Response.json({ id, result: { protocolVersion: '2025-06-18' } })
    }
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })

    const data: Record<string, unknown> = {
      querySportRecords: sampleRecordsText,
      queryActivityLapData: { lapGroups: [{ type: 2, laps: [sampleLap] }] },
      queryCustomActivityLapData: { laps: [{ ...sampleLap, distance: 1000 }] },
    }
    if (params.name === 'queryCustomActivityLapData') {
      assert.equal(params.arguments.startTimestamp, 130)
    }
    return Response.json({ id, result: { content: [{ text: JSON.stringify(data[params.name]) }] } })
  })

  const request = (path: string, cookie = '', method = 'GET') =>
    realFetch(home + path, { headers: { cookie, origin: home }, method, redirect: 'manual' })

  assert.equal((await request('/runs')).status, 401)
  for (const path of ['/', '/app.js', '/music.js', '/style.css']) {
    assert.equal((await request(path)).status, 200)
  }
  assert.equal((await request('/server/http/server.js')).status, 404)
  assert.equal((await request('/chunk-NONEXISTENT.js')).status, 404)

  const start = await request('/connect', '', 'POST')
  const cookie = start.headers.get('set-cookie')!.split(';')[0]
  const authUrl = new URL(((await start.json()) as { url: string }).url)
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256')

  const callback = `/callback?code=test&state=${authUrl.searchParams.get('state')}`
  assert.equal((await request(callback)).headers.get('location'), '/?error=auth')
  assert.equal((await request(callback, cookie)).headers.get('location'), '/')

  const fetchFirstRun = async () =>
    (
      (await (await request('/runs?end=2026-01-01', cookie)).json()) as Array<{
        index: string
        seconds: number
      }>
    )[0]
  const run = await fetchFirstRun()
  assert.equal(run.seconds, 600)
  assert.equal((await request(`/laps?index=${run.index}`)).status, 401)

  const readJson = async (suffix: string) =>
    (await request(suffix, cookie)).json() as Promise<unknown>
  assert.equal(((await readJson(`/laps?index=${run.index}`)) as number[][])[0][0], 1)
  assert.equal(
    ((await readJson(`/window?from=30&to=330&index=${run.index}`)) as number[][])[0][0],
    1,
  )
  assert.ok(
    ((await readJson(`/window?from=30&to=801&index=${run.index}`)) as { error?: string }).error,
  )

  await fetchFirstRun()
  assert.ok(((await readJson(`/laps?index=${run.index}`)) as { error?: string }).error)

  await request('/logout', cookie, 'POST')
  assert.deepEqual(await readJson('/status'), { connected: false })
})

test('COROS summaries may omit distance and totals cannot become laps', () => {
  assert.equal(parseCorosRecords(sampleRecordsText.replace('Distance: 2 km', ''))[0].summary, '')
  assert.throws(() => parseCorosLaps({ lapGroups: [{ type: -1, laps: [sampleLap] }] }))
  assert.throws(() => parseCorosRecords('10 records with unexpected format'))
  assert.throws(() => parseCorosLaps({ lapGroups: [{ type: 2, laps: [{ time: '300' }] }] }))
})

test('provider authorization failures and domain trust checks are enforced', async (t) => {
  assert.throws(() => assertTrustedCorosUrl('http://mcp.coros.com/mcp'))
  assert.throws(() => assertTrustedCorosUrl('https://evil.example/mcp'))
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  await assert.rejects(corosFetch('https://mock.coros.com/mcp'), UnauthorizedError)
})
