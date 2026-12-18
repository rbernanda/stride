import { z } from 'zod'

export const LAP_LIMITS = {
  maxMetric: 999_999,
  maxLapSeconds: 86_400,
  maxLapsPerRun: 600,
  maxSessionsPerImport: 200,
  maxNameLength: 256,
} as const

export const LAP_MODE = {
  unclassified: 0,
  work: 2,
  recovery: 3,
  warmUp: 4,
  coolDown: 5,
} as const

export const LAP_MODE_LABELS: Record<number, string> = {
  [LAP_MODE.work]: 'Work',
  [LAP_MODE.recovery]: 'Recovery',
  [LAP_MODE.warmUp]: 'Warm-up',
  [LAP_MODE.coolDown]: 'Cool-down',
}

const metricSchema = z.number().min(0).max(LAP_LIMITS.maxMetric)

/**
 * Tuple representation of a single workout lap:
 * `[distanceKm, durationSeconds, avgHeartRateBpm, avgCadenceSpm, avgPowerWatts, mode]`
 */
export const lapSchema = z.tuple([
  metricSchema,
  z.number().positive().max(LAP_LIMITS.maxLapSeconds),
  metricSchema.nullable(),
  metricSchema.nullable(),
  metricSchema.nullable(),
  z.number().int().min(0).max(255),
])

export type Lap = z.infer<typeof lapSchema>

export const workoutSessionSchema = z.object({
  name: z.string().trim().min(1).max(LAP_LIMITS.maxNameLength),
  date: z.iso.date(),
  laps: z.array(lapSchema).min(1).max(LAP_LIMITS.maxLapsPerRun),
})

export const sessionsSchema = z
  .array(workoutSessionSchema)
  .min(1)
  .max(LAP_LIMITS.maxSessionsPerImport)

export type WorkoutSession = z.infer<typeof workoutSessionSchema>

export interface Run {
  source?: 'strava'
  device?: string
  name: string
  date: string
  laps?: Lap[]
  summary?: string
  index?: string
  seconds?: number | null
}

export interface ActiveRun extends Run {
  laps: Lap[]
}

export function validateLaps(laps: unknown): Lap[] {
  const checked = lapSchema.array().min(1).max(LAP_LIMITS.maxLapsPerRun).safeParse(laps)
  if (!checked.success) throw new Error('Invalid laps. Use 1–600 valid laps per run.')
  return checked.data
}
