import { z } from 'zod'
import { LAP_MODE, validateLaps, type Lap } from '../../../shared/workout.js'
import type { CorosRecord } from './types.js'

const corosLapRowSchema = z.object({
  distance: z.number().nullish(),
  time: z.number(),
  avgHr: z.number().nullish(),
  avgCadence: z.number().nullish(),
  avgPower: z.number().nullish(),
  mode: z.number().nullish(),
})

type CorosLapRow = z.infer<typeof corosLapRowSchema>

const corosWindowResponseSchema = z.object({
  laps: z.array(corosLapRowSchema),
})

const corosLapGroupsResponseSchema = z.object({
  lapGroups: z.array(
    z.object({
      type: z.number(),
      laps: z.array(corosLapRowSchema).nullish(),
    }),
  ),
})

function normalizeCorosLaps(rows: CorosLapRow[], isCustomWindow: boolean): Lap[] {
  const distanceDivisor = isCustomWindow ? 1000 : 100_000
  return validateLaps(
    rows
      .filter((row) => row.time > 0)
      .map((row) => [
        (row.distance ?? 0) / distanceDivisor,
        row.time,
        row.avgHr ?? null,
        row.avgCadence ?? null,
        row.avgPower ?? null,
        isCustomWindow ? LAP_MODE.unclassified : (row.mode ?? LAP_MODE.unclassified),
      ]),
  )
}

export function parseCorosRecords(rawText: unknown): CorosRecord[] {
  if (typeof rawText !== 'string') {
    throw new Error('Unknown COROS activity format')
  }

  const list: CorosRecord[] = []
  for (const row of rawText.split(/\n(?=\s*\d+\.\s)/)) {
    const pair = row.match(/LabelId:\s*(\d+)\s*\|\s*SportType:\s*(\d+)/i)
    if (!pair) continue

    const start = Number(row.match(/startTimestamp\s*[=:]\s*(\d+)/)?.[1])
    const end = Number(row.match(/endTimestamp\s*[=:]\s*(\d+)/)?.[1])
    list.push({
      start,
      end,
      labelId: pair[1],
      sportType: Number(pair[2]),
      date: row.match(/\d{4}-\d\d-\d\d/)?.[0] ?? 'Unknown date',
      name: row.match(/Location:[ \t]*([^\n]+)/)?.[1]?.trim() || 'Run',
      summary: row.match(/Distance:\s*([^|\n]+)/)?.[1]?.trim() || '',
    })
  }

  if (!list.length && !/\b0 records|no (?:sport|workout|activity|record|data)/i.test(rawText)) {
    throw new Error('Unrecognized activity list. Try importing a file.')
  }

  return list
}

export function parseCorosWindowLaps(data: unknown): Lap[] {
  const parsed = corosWindowResponseSchema.parse(data)
  return normalizeCorosLaps(parsed.laps, true)
}

export function parseCorosLaps(data: unknown): Lap[] {
  const groups = corosLapGroupsResponseSchema.parse(data).lapGroups
  const available = groups.filter((group) => group.type !== -1 && group.laps?.length)
  const selected =
    available.find((group) => group.type === 2) ??
    available.toSorted((a, b) => (b.laps?.length ?? 0) - (a.laps?.length ?? 0))[0]

  if (!selected?.laps) {
    throw new Error('No recorded laps found.')
  }
  return normalizeCorosLaps(selected.laps, false)
}
