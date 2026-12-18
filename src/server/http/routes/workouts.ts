import type { ServerResponse } from 'node:http'
import { z } from 'zod'
import type { StravaCredentials } from '../../config.js'
import {
  callCorosTool,
  parseCorosLaps,
  parseCorosRecords,
  parseCorosWindowLaps,
} from '../../providers/coros/index.js'
import { fetchStravaActivities, fetchStravaLaps } from '../../providers/strava/index.js'
import { generateToken, type LocalSession } from '../../session.js'
import { sendJson } from '../response.js'

const COROS_RUNNING_SPORT_CODES = [100, 101, 102, 103]
const COROS_WINDOW_DAYS = 29
const MILLISECONDS_PER_DAY = 86_400_000
const WORKOUT_PATHS = new Set(['/runs', '/laps', '/window'])

export interface WorkoutRouteContext {
  pathname: string
  query: URLSearchParams
  session: LocalSession
  stravaClient: StravaCredentials | undefined
  res: ServerResponse
}

function formatCorosDate(date: Date): string {
  return date.toISOString().slice(0, 10).replaceAll('-', '')
}

async function handleStravaWorkoutRoute(
  ctx: WorkoutRouteContext & { stravaClient: StravaCredentials },
): Promise<void> {
  const { pathname, query, session, stravaClient, res } = ctx
  const account = session.strava!

  if (pathname === '/runs') {
    const endDate = z.iso.date().safeParse(query.get('end'))
    if (!endDate.success) {
      sendJson(res, { error: 'Choose a valid end date.' }, 400)
      return
    }
    sendJson(res, await fetchStravaActivities(stravaClient, account, endDate.data))
    return
  }

  if (pathname === '/window') {
    sendJson(res, { error: 'Time windows require COROS.' }, 400)
    return
  }

  const result = await fetchStravaLaps(stravaClient, account, query.get('index') ?? '')
  if (result) sendJson(res, result)
  else sendJson(res, { error: 'Reload your run list.' }, 404)
}

async function handleCorosWorkoutRoute(ctx: WorkoutRouteContext): Promise<void> {
  const { pathname, query, session, res } = ctx
  if (!session.token) {
    sendJson(res, { error: 'Connect COROS again to load runs.' }, 401)
    return
  }

  if (pathname === '/runs') {
    const endDate = z.iso.date().safeParse(query.get('end'))
    if (!endDate.success) {
      sendJson(res, { error: 'Choose a valid end date.' }, 400)
      return
    }

    const end = new Date(`${endDate.data}T12:00:00Z`)
    const start = new Date(+end - COROS_WINDOW_DAYS * MILLISECONDS_PER_DAY)
    const runs = parseCorosRecords(
      await callCorosTool(session, 'querySportRecords', {
        startDate: formatCorosDate(start),
        endDate: formatCorosDate(end),
        sportTypeCodes: COROS_RUNNING_SPORT_CODES,
        limit: 50,
      }),
    )

    // Assign fresh opaque IDs per query so a second tab's search cannot silently
    // swap the run referenced by an older tab.
    session.list = new Map(runs.map((run) => [generateToken(), run]))
    sendJson(
      res,
      Array.from(session.list, ([index, { name, date, summary, start: runStart, end: runEnd }]) => {
        const span = runEnd - runStart
        return {
          name,
          date,
          summary,
          index,
          seconds: Number.isFinite(span) ? span : null,
        }
      }),
    )
    return
  }

  const run = session.list?.get(query.get('index') ?? '')
  if (!run) {
    sendJson(res, { error: 'Reload your run list.' }, 404)
    return
  }

  if (pathname === '/window') {
    const rawFrom = query.get('from')
    const fromSeconds = Number(rawFrom)
    const toSeconds = Number(query.get('to'))
    if (
      !rawFrom ||
      !Number.isInteger(fromSeconds) ||
      !Number.isInteger(toSeconds) ||
      !(fromSeconds >= 0 && toSeconds > fromSeconds && toSeconds <= run.end - run.start)
    ) {
      sendJson(res, { error: 'Use a time range within this run.' }, 400)
      return
    }

    const data = await callCorosTool(session, 'queryCustomActivityLapData', {
      labelId: run.labelId,
      sportType: run.sportType,
      startTimestamp: run.start + fromSeconds,
      endTimestamp: run.start + toSeconds,
    })
    sendJson(res, parseCorosWindowLaps(data))
    return
  }

  const lapData = await callCorosTool(session, 'queryActivityLapData', {
    labelId: run.labelId,
    sportType: run.sportType,
  })
  sendJson(res, parseCorosLaps(lapData))
}

export async function handleWorkoutRoute(ctx: WorkoutRouteContext): Promise<boolean> {
  if (!WORKOUT_PATHS.has(ctx.pathname)) return false

  if (ctx.stravaClient && ctx.session.strava) {
    await handleStravaWorkoutRoute({ ...ctx, stravaClient: ctx.stravaClient })
    return true
  }

  await handleCorosWorkoutRoute(ctx)
  return true
}
