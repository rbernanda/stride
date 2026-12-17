import { z } from 'zod'
import { randomBytes } from 'node:crypto'
import { validate } from '../client/arrangement.js'
import { Unauthorized } from './coros.js'

export type Credentials = { client_id: string; client_secret: string }
export function credentials(): Credentials | undefined {
  const { STRAVA_CLIENT_ID: client_id, STRAVA_CLIENT_SECRET: client_secret } = process.env
  if (client_id && /^\d+$/.test(client_id) && client_secret) return { client_id, client_secret }
}
const token = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_at: z.number().int(),
})
type Token = z.infer<typeof token>
const summary = z.object({
  id: z.number().int().positive(),
  sport_type: z.string(),
  name: z.string(),
  start_date_local: z.string(),
  distance: z.number().nonnegative(),
  moving_time: z.number(),
  elapsed_time: z.number(),
})
const lap = z.object({
  distance: z.number(),
  moving_time: z.number(),
  elapsed_time: z.number(),
  average_heartrate: z.number().nullish(),
  average_cadence: z.number().nullish(),
  average_watts: z.number().nullish(),
})
export type Account = {
  token: Token
  refresh?: Promise<Token>
  runs?: Map<string, z.infer<typeof summary>>
}
export function authorize(client: Credentials, home: string, state: string) {
  return (
    'https://www.strava.com/oauth/authorize?' +
    new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: home + '/strava/callback',
      response_type: 'code',
      scope: 'activity:read',
      state,
    })
  )
}
async function request(path: string, options: RequestInit) {
  const response = await fetch('https://www.strava.com' + path, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (
    response.status === 401 ||
    response.status === 403 ||
    (!response.ok && response.status === 400 && path === '/oauth/token')
  )
    throw new Unauthorized()
  if (response.status === 429) throw Error('Strava rate limit reached. Try again later.')
  if (!response.ok) throw Error('Strava request failed. Please retry.')
  if (path === '/oauth/revoke') return
  return response.json() as Promise<unknown>
}
async function exchange(client: Credentials, params: Record<string, string>) {
  return token.parse(
    await request('/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({ ...client, ...params }),
    }),
  )
}
export async function connect(client: Credentials, code: string): Promise<Account> {
  return { token: await exchange(client, { grant_type: 'authorization_code', code }) }
}
async function access(client: Credentials, account: Account) {
  if (account.token.expires_at <= Date.now() / 1000 + 60) {
    account.refresh ??= exchange(client, {
      grant_type: 'refresh_token',
      refresh_token: account.token.refresh_token,
    })
      .then((value) => (account.token = value))
      .finally(() => delete account.refresh)
    await account.refresh
  }
  return { Authorization: 'Bearer ' + account.token.access_token }
}
export async function disconnect(client: Credentials, account: Account) {
  await account.refresh
  const basic = Buffer.from(client.client_id + ':' + client.client_secret).toString('base64')
  await request('/oauth/revoke', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + basic },
    body: new URLSearchParams({
      token: account.token.refresh_token,
      token_type_hint: 'refresh_token',
    }),
  })
}
export async function activities(client: Credentials, account: Account, date: string) {
  const before = Date.parse(date + 'T00:00:00Z') / 1000 + 86400
  const query = new URLSearchParams({
    before: String(before),
    after: String(before - 30 * 86400 - 1),
    per_page: '200',
  })
  const data = await request('/api/v3/athlete/activities?' + query, {
    headers: await access(client, account),
  })
  const rows = summary
    .array()
    .parse(data)
    .filter((r) => ['Run', 'TrailRun', 'VirtualRun'].includes(r.sport_type))
    .slice(0, 50)
  account.runs = new Map(rows.map((r) => [randomBytes(24).toString('base64url'), r]))
  return Array.from(account.runs, ([index, r]) => ({
    index,
    name: r.name,
    date: r.start_date_local.slice(0, 10),
    summary: (r.distance / 1000).toFixed(2) + ' km',
    seconds: null,
    source: 'strava',
  }))
}
export async function laps(client: Credentials, account: Account, index: string) {
  const run = account.runs?.get(index)
  if (!run) return
  const data = await request('/api/v3/activities/' + run.id, {
    headers: await access(client, account),
  })
  const detail = z
    .object({
      id: z.literal(run.id),
      laps: lap.array().nullish(),
      device_name: z.string().nullish(),
    })
    .parse(data)
  const rows: z.infer<typeof lap>[] = detail.laps?.length ? detail.laps : [run]
  return {
    device: detail.device_name ?? '',
    laps: validate(
      rows.map((l) => [
        l.distance / 1000,
        l.moving_time || l.elapsed_time,
        l.average_heartrate ?? null,
        l.average_cadence ? 2 * l.average_cadence : null,
        l.average_watts ?? null,
        0,
      ]),
    ),
  }
}
