import { LAP_MODE } from '../../shared/workout.js'
import { extractIsoDate, getElementsByTag, readTagText } from './xml.js'

export function mapTcxIntensityToLapMode(intensity: string | undefined): number {
  const normalized = intensity?.trim().toLowerCase()
  if (normalized === 'active') return LAP_MODE.work
  if (normalized === 'resting' || normalized === 'rest' || normalized === 'recovery') {
    return LAP_MODE.recovery
  }
  if (normalized === 'warmup' || normalized === 'warm-up') return LAP_MODE.warmUp
  if (normalized === 'cooldown' || normalized === 'cool-down') return LAP_MODE.coolDown
  return LAP_MODE.unclassified
}

export function parseTcx(doc: Document) {
  return getElementsByTag(doc, 'Activity').map((activity) => {
    const laps = getElementsByTag(activity, 'Lap')
    return {
      name: activity.getAttribute('Sport') || 'TCX activity',
      date: extractIsoDate(
        readTagText(activity, 'Id') || laps[0]?.getAttribute('StartTime') || undefined,
      ),
      laps: laps.map((lap) => {
        const hrElement = getElementsByTag(lap, 'AverageHeartRateBpm')[0]
        const cadenceStrides = Number(readTagText(lap, 'AvgRunCadence'))
        return [
          Number(readTagText(lap, 'DistanceMeters')) / 1000,
          Number(readTagText(lap, 'TotalTimeSeconds')),
          hrElement ? Number(readTagText(hrElement, 'Value')) : null,
          cadenceStrides ? cadenceStrides * 2 : null,
          Number(readTagText(lap, 'AvgWatts')) || null,
          mapTcxIntensityToLapMode(readTagText(lap, 'Intensity')),
        ]
      }),
    }
  })
}
