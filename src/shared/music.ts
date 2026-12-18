import { LAP_MODE, type Lap } from './workout.js'

/**
 * Keep choice order stable: indices map directly to arrangement tempos and
 * deterministic audio synthesis patterns.
 */
export const MUSIC_OPTIONS = {
  genre: {
    label: 'Style',
    choices: ['Hip-hop / trap', 'Drum & bass', 'House', 'Synthwave', 'Ambient'],
  },
  energy: {
    label: 'Energy',
    choices: ['Race day', 'Steady', 'Chill'],
  },
  mood: {
    label: 'Mood',
    choices: ['Driving', 'Euphoric', 'Dark', 'Warm'],
  },
  key: {
    label: 'Key',
    choices: ['F minor', 'A minor', 'D minor', 'C minor', 'G minor', 'E minor'],
  },
  timing: {
    label: 'Tempo',
    choices: ['Adapt cadence', 'Match cadence', 'Follow heart rate', 'Fixed BPM'],
  },
  voice: {
    label: 'Vocals',
    choices: ['Synth chops', 'Instrumental'],
  },
  length: {
    label: 'Length',
    choices: ['2½ minutes', '1 minute', '3 minutes', '5 minutes'],
  },
  bass: {
    label: 'Bass',
    choices: ['Heavy', 'Balanced', 'Light'],
  },
} as const

export const KEY_SEMITONE_OFFSETS = [0, 4, -3, -5, 2, -1] as const

export type SettingKey = keyof typeof MUSIC_OPTIONS

export type Settings = Record<SettingKey, number>

export const DEFAULT_SETTINGS: Settings = {
  genre: 0,
  energy: 0,
  mood: 0,
  key: 0,
  timing: 0,
  voice: 0,
  length: 0,
  bass: 0,
}

export const AI_MIX_REQUIRED_KEYS = ['genre', 'energy', 'bass'] as const

export const AI_MIX_OPTIONAL_KEYS = ['mood', 'key'] as const

export const AI_MIX_KEYS = [...AI_MIX_REQUIRED_KEYS, ...AI_MIX_OPTIONAL_KEYS] as const

export type AiMixKey = (typeof AI_MIX_KEYS)[number]

export interface AiMixSettings {
  genre: number
  energy: number
  bass: number
  mood?: number
  key?: number
  note?: string
}

export interface AutoMixResult {
  genre: number
  energy: number
  bass: number
  mood: number
  key: number
  note: string
}

/**
 * Deterministic local heuristic that picks musical settings directly from the
 * selected workout laps without calling an external model.
 */
export function suggestAutoMix(laps: Lap[], chosen: boolean[]): AutoMixResult {
  const selected = laps.filter((_, index) => chosen[index])
  const source = selected.length ? selected : laps

  let totalKm = 0
  let totalSec = 0
  let hrSum = 0
  let hrCount = 0
  let workCount = 0
  let recoveryCount = 0

  for (const [km, sec, hr, , , mode] of source) {
    totalKm += km
    totalSec += sec
    if (hr && hr > 0) {
      hrSum += hr
      hrCount++
    }
    if (mode === LAP_MODE.work) workCount++
    if (mode === LAP_MODE.recovery) recoveryCount++
  }

  const paceSecPerKm = totalKm > 0.05 ? totalSec / totalKm : 315
  const avgHr = hrCount > 0 ? hrSum / hrCount : null
  const isIntervalSession = workCount >= 2 && (recoveryCount >= 1 || source.length >= 4)

  let genre: number
  let energy: number
  let bass: number
  let mood: number
  let key: number
  let reason: string

  if (paceSecPerKm < 260 || (avgHr !== null && avgHr >= 170)) {
    genre = isIntervalSession ? 1 : 0 // DnB or Hip-hop/trap
    energy = 0 // Race day
    bass = 0 // Heavy
    mood = 0 // Driving
    key = 1 // A minor
    reason = 'fast pace and high effort'
  } else if (isIntervalSession || (avgHr !== null && avgHr >= 155)) {
    genre = paceSecPerKm < 295 ? 1 : 0
    energy = 0
    bass = 0
    mood = 1 // Euphoric
    key = 0
    reason = 'structured interval surges'
  } else if (paceSecPerKm > 375 || (avgHr !== null && avgHr <= 135)) {
    genre = totalSec > 2400 ? 4 : 3 // Ambient or Synthwave
    energy = 2 // Chill
    bass = 2 // Light
    mood = 3 // Warm
    key = 3 // C minor
    reason = 'easy recovery pace'
  } else if (totalSec > 2700) {
    genre = 3 // Synthwave
    energy = 1
    bass = 1
    mood = 1 // Euphoric
    key = 2 // D minor
    reason = 'long endurance groove'
  } else {
    genre = 2 // House
    energy = 1
    bass = 1
    mood = 1 // Euphoric
    key = 4 // G minor
    reason = 'smooth tempo flow'
  }

  return {
    genre,
    energy,
    bass,
    mood,
    key,
    note: `Auto-mix matched to ${reason}: ${MUSIC_OPTIONS.genre.choices[genre]}, ${MUSIC_OPTIONS.energy.choices[energy].toLowerCase()}, ${MUSIC_OPTIONS.mood.choices[mood].toLowerCase()}.`,
  }
}

export const MAX_RENDER_DURATION_SECONDS = 305

export const OUTRO_TAIL_SECONDS = 2
