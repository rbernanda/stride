import { z } from 'zod'
import { validateLaps, type Lap, type Run } from '../../shared/workout.js'

export class SessionExpiredError extends Error {
  constructor() {
    super('Session expired. Connect again.')
    this.name = 'SessionExpiredError'
  }
}

const statusSchema = z.object({
  connected: z.boolean(),
  stravaEnabled: z.boolean().optional(),
  stravaConnected: z.boolean().optional(),
})

const runListSchema = z.array(
  z.object({
    name: z.string(),
    date: z.string(),
    index: z.string(),
    seconds: z.number().nullable(),
    summary: z.string().optional(),
    source: z.literal('strava').optional(),
  }),
)

const stravaLapsSchema = z.object({
  device: z.string(),
  laps: z.unknown(),
})

const authRedirectSchema = z.object({
  url: z.url({ protocol: /^https$/ }),
})

export type LocalStatus = z.infer<typeof statusSchema>

async function requestJson(
  path: string,
  method: 'GET' | 'POST' = 'GET',
  onUnauthorized?: () => void,
): Promise<unknown> {
  const response = await fetch(path, { method })
  if (response.status === 401) {
    onUnauthorized?.()
    throw new SessionExpiredError()
  }
  const payload = (await response.json()) as { error?: string }
  if (!response.ok) {
    throw new Error(payload.error || 'Request failed')
  }
  return payload
}

export function createLocalApi(onUnauthorized: () => void) {
  return {
    async fetchStatus(): Promise<LocalStatus> {
      return statusSchema.parse(await requestJson('/status', 'GET', onUnauthorized))
    },

    async fetchRuns(endDate: string): Promise<Run[]> {
      const query = new URLSearchParams({ end: endDate })
      return runListSchema.parse(await requestJson(`/runs?${query}`, 'GET', onUnauthorized))
    },

    async fetchLaps(run: Run): Promise<{ laps: Lap[]; device?: string }> {
      const query = new URLSearchParams({ index: run.index ?? '' })
      const payload = await requestJson(`/laps?${query}`, 'GET', onUnauthorized)
      if (run.source === 'strava') {
        const detail = stravaLapsSchema.parse(payload)
        return { laps: validateLaps(detail.laps), device: detail.device }
      }
      return { laps: validateLaps(payload) }
    },

    async fetchWindowLaps(index: string, fromSeconds: number, toSeconds: number): Promise<Lap[]> {
      const query = new URLSearchParams({
        index,
        from: String(fromSeconds),
        to: String(toSeconds),
      })
      const payload = await requestJson(`/window?${query}`, 'GET', onUnauthorized)
      return validateLaps(payload)
    },

    async startAuth(path: '/connect' | '/strava/connect'): Promise<string> {
      const payload = await requestJson(path, 'POST', onUnauthorized)
      return authRedirectSchema.parse(payload).url
    },

    async logout(): Promise<void> {
      await requestJson('/logout', 'POST', onUnauthorized)
    },
  }
}

export type LocalApi = ReturnType<typeof createLocalApi>
