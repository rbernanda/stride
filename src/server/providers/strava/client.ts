import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { LAP_MODE, validateLaps, type Lap } from '../../../shared/workout.js'
import type { StravaCredentials } from '../../config.js'
import { UnauthorizedError } from '../../errors.js'

const STRAVA_ORIGIN = 'https://www.strava.com'
const STRAVA_TIMEOUT_MS = 20_000
const RUN_SPORT_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun'])
const SECONDS_PER_DAY = 86_400
const TOKEN_EXPIRY_BUFFER_SECONDS = 60

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_at: z.number().int(),
})

type StravaToken = z.infer<typeof tokenSchema>

const activitySummarySchema = z.object({
  id: z.number().int().positive(),
  sport_type: z.string(),
  name: z.string(),
  start_date_local: z.string(),
  distance: z.number().nonnegative(),
  moving_time: z.number(),
  elapsed_time: z.number(),
})

type StravaActivitySummary = z.infer<typeof activitySummarySchema>

const stravaLapSchema = z.object({
  distance: z.number(),
  moving_time: z.number(),
  elapsed_time: z.number(),
  average_heartrate: z.number().nullish(),
  average_cadence: z.number().nullish(),
  average_watts: z.number().nullish(),
})

type StravaLap = z.infer<typeof stravaLapSchema>

export interface StravaAccount {
  token: StravaToken
  refresh?: Promise<StravaToken>
  runs?: Map<string, StravaActivitySummary>
}

export function buildStravaAuthorizeUrl(
  credentials: StravaCredentials,
  homeOrigin: string,
  state: string,
): string {
  const query = new URLSearchParams({
    client_id: credentials.client_id,
    redirect_uri: `${homeOrigin}/strava/callback`,
    response_type: 'code',
    scope: 'activity:read',
    state,
  })
  return `${STRAVA_ORIGIN}/oauth/authorize?${query}`
}

async function stravaRequest(path: string, options: RequestInit): Promise<unknown> {
  const response = await fetch(`${STRAVA_ORIGIN}${path}`, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(STRAVA_TIMEOUT_MS),
  })

  if (
    response.status === 401 ||
    response.status === 403 ||
    (!response.ok && response.status === 400 && path === '/oauth/token')
  ) {
    throw new UnauthorizedError()
  }
  if (response.status === 429) {
    throw new Error('Strava rate limit reached. Try again later.')
  }
  if (!response.ok) {
    throw new Error('Strava request failed. Please retry.')
  }
  if (path === '/oauth/revoke') return undefined
  return response.json() as Promise<unknown>
}

async function exchangeToken(
  credentials: StravaCredentials,
  params: Record<string, string>,
): Promise<StravaToken> {
  const data = await stravaRequest('/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ ...credentials, ...params }),
  })
  return tokenSchema.parse(data)
}

export async function connectStravaAccount(
  credentials: StravaCredentials,
  code: string,
): Promise<StravaAccount> {
  return {
    token: await exchangeToken(credentials, { grant_type: 'authorization_code', code }),
  }
}

async function getBearerHeaders(
  credentials: StravaCredentials,
  account: StravaAccount,
): Promise<{ Authorization: string }> {
  const needsRefresh = account.token.expires_at <= Date.now() / 1000 + TOKEN_EXPIRY_BUFFER_SECONDS
  if (needsRefresh) {
    account.refresh ??= exchangeToken(credentials, {
      grant_type: 'refresh_token',
      refresh_token: account.token.refresh_token,
    })
      .then((renewed) => (account.token = renewed))
      .finally(() => {
        delete account.refresh
      })
    await account.refresh
  }
  return { Authorization: `Bearer ${account.token.access_token}` }
}

export async function disconnectStravaAccount(
  credentials: StravaCredentials,
  account: StravaAccount,
): Promise<void> {
  await account.refresh
  const basic = Buffer.from(`${credentials.client_id}:${credentials.client_secret}`).toString(
    'base64',
  )
  await stravaRequest('/oauth/revoke', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}` },
    body: new URLSearchParams({
      token: account.token.refresh_token,
      token_type_hint: 'refresh_token',
    }),
  })
}

export async function fetchStravaActivities(
  credentials: StravaCredentials,
  account: StravaAccount,
  endDate: string,
) {
  const before = Date.parse(`${endDate}T00:00:00Z`) / 1000 + SECONDS_PER_DAY
  const query = new URLSearchParams({
    before: String(before),
    after: String(before - 30 * SECONDS_PER_DAY - 1),
    per_page: '200',
  })

  const data = await stravaRequest(`/api/v3/athlete/activities?${query}`, {
    headers: await getBearerHeaders(credentials, account),
  })

  const runs = activitySummarySchema
    .array()
    .parse(data)
    .filter((activity) => RUN_SPORT_TYPES.has(activity.sport_type))
    .slice(0, 50)

  account.runs = new Map(runs.map((run) => [randomBytes(24).toString('base64url'), run]))
  return Array.from(account.runs, ([index, run]) => ({
    index,
    name: run.name,
    date: run.start_date_local.slice(0, 10),
    summary: `${(run.distance / 1000).toFixed(2)} km`,
    seconds: null,
    source: 'strava' as const,
  }))
}

export async function fetchStravaLaps(
  credentials: StravaCredentials,
  account: StravaAccount,
  index: string,
): Promise<{ device: string; laps: Lap[] } | undefined> {
  const run = account.runs?.get(index)
  if (!run) return undefined

  const data = await stravaRequest(`/api/v3/activities/${run.id}`, {
    headers: await getBearerHeaders(credentials, account),
  })

  const detail = z
    .object({
      id: z.literal(run.id),
      laps: stravaLapSchema.array().nullish(),
      device_name: z.string().nullish(),
    })
    .parse(data)

  const rows: StravaLap[] = detail.laps?.length ? detail.laps : [run]
  return {
    device: detail.device_name ?? '',
    laps: validateLaps(
      rows.map((lap) => [
        lap.distance / 1000,
        lap.moving_time || lap.elapsed_time,
        lap.average_heartrate ?? null,
        lap.average_cadence ? 2 * lap.average_cadence : null,
        lap.average_watts ?? null,
        LAP_MODE.unclassified,
      ]),
    ),
  }
}
