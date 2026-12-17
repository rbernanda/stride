import { z } from 'zod'
const metric = z.number().min(0).max(999999)
export const lapSchema = z.tuple([
  metric,
  z.number().positive().max(86400),
  metric.nullable(),
  metric.nullable(),
  metric.nullable(),
  z.number().int().min(0).max(255),
])
export type Lap = z.infer<typeof lapSchema>
export const sessions = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(256),
      date: z.iso.date(),
      laps: z.array(lapSchema).min(1).max(600),
    }),
  )
  .min(1)
  .max(200)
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
export const options = {
  genre: ['Style', 'Hip-hop / trap', 'Drum & bass', 'House', 'Synthwave', 'Ambient'],
  energy: ['Energy', 'Race day', 'Steady', 'Chill'],
  timing: ['Tempo', 'Adapt cadence', 'Match cadence', 'Follow heart rate', 'Fixed BPM'],
  voice: ['Vocals', 'Synth chops', 'Instrumental'],
  length: ['Length', '2½ minutes', '1 minute', '3 minutes', '5 minutes'],
  bass: ['Bass', 'Heavy', 'Balanced', 'Light'],
}
export type Settings = Record<keyof typeof options, number>
export const maxDuration = 305
