import { LAP_MODE } from '../../shared/workout.js'
import { extractIsoDate } from './xml.js'

export function mapFitIntensityToLapMode(intensity: unknown): number {
  if (intensity === 0 || intensity === 'active' || intensity === 5 || intensity === 'interval') {
    return LAP_MODE.work
  }
  if (intensity === 1 || intensity === 'rest' || intensity === 4 || intensity === 'recovery') {
    return LAP_MODE.recovery
  }
  if (intensity === 2 || intensity === 'warmup') return LAP_MODE.warmUp
  if (intensity === 3 || intensity === 'cooldown') return LAP_MODE.coolDown
  return LAP_MODE.unclassified
}

export async function parseFit(file: File) {
  const { default: FitParser } = await import('fit-file-parser')
  const result = await new FitParser({ force: false, strict: true }).parseAsync(
    await file.arrayBuffer(),
  )
  const rows = result.laps?.length ? result.laps : result.sessions
  if (!rows?.length) {
    throw new Error('No laps or sessions in FIT file.')
  }

  return [
    {
      name: 'FIT activity',
      date: extractIsoDate(rows[0].start_time?.toISOString()),
      laps: rows.map((row) => [
        (row.total_distance ?? 0) / 1000,
        row.total_timer_time ?? row.total_elapsed_time,
        row.avg_heart_rate ?? null,
        row.sport === 'running' && row.avg_cadence ? row.avg_cadence * 2 : null,
        row.avg_power ?? null,
        'intensity' in row ? mapFitIntensityToLapMode(row.intensity) : LAP_MODE.unclassified,
      ]),
    },
  ]
}
