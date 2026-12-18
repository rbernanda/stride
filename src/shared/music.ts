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

export type SettingKey = keyof typeof MUSIC_OPTIONS

export type Settings = Record<SettingKey, number>

export const AI_MIX_KEYS = ['genre', 'energy', 'bass'] as const

export type AiMixKey = (typeof AI_MIX_KEYS)[number]

export type AiMixSettings = Record<AiMixKey, number>

export const MAX_RENDER_DURATION_SECONDS = 305

export const OUTRO_TAIL_SECONDS = 2
