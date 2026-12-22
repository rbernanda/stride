import { z } from 'zod'
import { MAX_RENDER_DURATION_SECONDS, OUTRO_TAIL_SECONDS, type Settings } from './music.js'
import { LAP_MODE, workoutSessionSchema, type Lap, type WorkoutSession } from './workout.js'

const GENRE_BASE_TEMPOS = [145, 172, 124, 104, 76] as const
const ENERGY_TEMPO_SCALE = [1, 0.93, 0.82] as const
const TARGET_LENGTH_SECONDS = [150, 60, 180, 300] as const
const DEFAULT_CADENCE_SPM = 180
const MIN_TEMPO_BPM = 40
const MAX_TEMPO_BPM = 230
const MIN_WEIGHT_SECONDS = 0.001

export interface ArrangementPart {
  i: number
  sec: number
  km: number
  hr: number | null
  spm: number | null
  power: number | null
  mode: number
  paceSecPerKm: number | null
  tempo: number
  start: number
  duration: number
}

export interface ArrangementPlan extends Settings {
  parts: ArrangementPart[]
  sum: number
  duration: number
  tooLong: boolean
  variation?: number
}

export const pacerWorkoutSpecSchema = z.object({
  name: z.string().trim().min(1).max(120),
  date: z.iso.date(),
  warmUpSec: z.number().int().min(0).max(3600),
  reps: z.number().int().min(1).max(20),
  workSec: z.number().int().min(15).max(3600),
  workCadenceSpm: z.number().int().min(120).max(220),
  workPaceSecPerKm: z.number().int().min(150).max(720),
  recoverySec: z.number().int().min(0).max(1800),
  coolDownSec: z.number().int().min(0).max(3600),
})

export type PacerWorkoutSpec = z.infer<typeof pacerWorkoutSpecSchema>

/**
 * Generates a validated structured interval workout session for prospective
 * cadence-locked training mixes.
 */
export function createPacerWorkout(rawSpec: PacerWorkoutSpec): WorkoutSession {
  const spec = pacerWorkoutSpecSchema.parse(rawSpec)
  const laps: Lap[] = []
  const easyPaceSecPerKm = Math.round(spec.workPaceSecPerKm * 1.28)
  const easyCadence = Math.max(140, spec.workCadenceSpm - 14)

  if (spec.warmUpSec > 0) {
    laps.push([
      Number((spec.warmUpSec / easyPaceSecPerKm).toFixed(3)),
      spec.warmUpSec,
      134,
      easyCadence,
      145,
      LAP_MODE.warmUp,
    ])
  }

  for (let rep = 0; rep < spec.reps; rep++) {
    const progressiveHr = Math.min(188, 162 + rep * 3)
    const progressiveWatts = Math.min(340, 205 + rep * 6)
    laps.push([
      Number((spec.workSec / spec.workPaceSecPerKm).toFixed(3)),
      spec.workSec,
      progressiveHr,
      spec.workCadenceSpm,
      progressiveWatts,
      LAP_MODE.work,
    ])

    if (spec.recoverySec > 0 && rep < spec.reps - 1) {
      laps.push([
        Number((spec.recoverySec / (easyPaceSecPerKm * 1.15)).toFixed(3)),
        spec.recoverySec,
        Math.max(132, progressiveHr - 22),
        Math.max(130, spec.workCadenceSpm - 26),
        115,
        LAP_MODE.recovery,
      ])
    }
  }

  if (spec.coolDownSec > 0) {
    laps.push([
      Number((spec.coolDownSec / (easyPaceSecPerKm * 1.08)).toFixed(3)),
      spec.coolDownSec,
      138,
      Math.max(140, spec.workCadenceSpm - 18),
      130,
      LAP_MODE.coolDown,
    ])
  }

  return workoutSessionSchema.parse({
    name: spec.name,
    date: spec.date,
    laps,
  })
}

/**
 * Selects work laps occurring before the first cool-down lap.
 * Falls back to selecting all laps when no work laps qualify.
 */
export function selectMainEfforts(laps: Lap[]): boolean[] {
  const firstCoolDownIndex = laps.findIndex((lap) => lap[5] === LAP_MODE.coolDown)
  const selected = laps.map(
    (lap, index) =>
      lap[5] === LAP_MODE.work && (firstCoolDownIndex < 0 || index < firstCoolDownIndex),
  )
  if (!selected.some(Boolean)) selected.fill(true)
  return selected
}

function computeLapTempo(hr: number | null, spm: number | null, settings: Settings): number {
  const baseTempo = GENRE_BASE_TEMPOS[settings.genre]
  const energyScale = ENERGY_TEMPO_SCALE[settings.energy]

  const candidates = [
    ((baseTempo * (spm || DEFAULT_CADENCE_SPM)) / DEFAULT_CADENCE_SPM) * energyScale,
    spm || baseTempo,
    hr || baseTempo,
    baseTempo,
  ]

  const rawTempo = candidates[settings.timing]
  return Math.round(Math.min(MAX_TEMPO_BPM, Math.max(MIN_TEMPO_BPM, rawTempo)))
}

/**
 * Converts selected workout laps and musical settings into a beat-aligned
 * arrangement timeline.
 */
export function arrange(
  laps: Lap[],
  chosen: boolean[],
  settings: Settings,
  variation = 0,
): ArrangementPlan {
  const parts: ArrangementPart[] = laps
    .map(([km, sec, hr, spm, power, mode], i) => ({
      i,
      sec,
      km,
      hr,
      spm,
      power,
      mode,
      paceSecPerKm: km > 0.001 ? sec / km : null,
      tempo: computeLapTempo(hr, spm, settings),
      start: 0,
      duration: 0,
    }))
    .filter((part) => chosen[part.i])

  const sum = parts.reduce((total, part) => total + part.sec, 0)
  let remainingSeconds = TARGET_LENGTH_SECONDS[settings.length]
  let remainingWeight = sum
  let cursor = 0

  for (const part of parts) {
    const beatSeconds = 60 / part.tempo
    const proportionalDuration =
      (remainingSeconds * part.sec) / Math.max(remainingWeight, MIN_WEIGHT_SECONDS)
    part.start = cursor
    part.duration = Math.max(
      beatSeconds,
      Math.round(proportionalDuration / beatSeconds) * beatSeconds,
    )
    remainingSeconds -= part.duration
    remainingWeight -= part.sec
    cursor += part.duration
  }

  const duration = cursor + OUTRO_TAIL_SECONDS
  const normalizedVariation = Number.isFinite(variation) ? Math.max(0, Math.floor(variation)) : 0
  return {
    ...settings,
    parts,
    sum,
    duration,
    tooLong: duration > MAX_RENDER_DURATION_SECONDS,
    variation: normalizedVariation,
  }
}
