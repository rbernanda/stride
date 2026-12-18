import { MAX_RENDER_DURATION_SECONDS, OUTRO_TAIL_SECONDS, type Settings } from './music.js'
import { LAP_MODE, type Lap } from './workout.js'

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
  tempo: number
  start: number
  duration: number
}

export interface ArrangementPlan extends Settings {
  parts: ArrangementPart[]
  sum: number
  duration: number
  tooLong: boolean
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
export function arrange(laps: Lap[], chosen: boolean[], settings: Settings): ArrangementPlan {
  const parts: ArrangementPart[] = laps
    .map(([km, sec, hr, spm, power], i) => ({
      i,
      sec,
      km,
      hr,
      spm,
      power,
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
  return {
    ...settings,
    parts,
    sum,
    duration,
    tooLong: duration > MAX_RENDER_DURATION_SECONDS,
  }
}
