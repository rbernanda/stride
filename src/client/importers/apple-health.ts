import { LAP_LIMITS, LAP_MODE, type Lap, type Run } from '../../shared/workout.js'
import { extractIsoDate, getElementsByTag, parseSafeXml } from './xml.js'

const MAX_RECORD_BUFFER_CHARS = 5_000_000
const DISTANCE_TO_KM: Record<string, number> = {
  mi: 1.609344,
  km: 1,
  m: 0.001,
}
const DURATION_TO_SECONDS: Record<string, number> = {
  min: 60,
  s: 1,
  hr: 3600,
}

/**
 * Streams an Apple Health export.xml file and extracts running workout summaries
 * without loading the full export into the DOM.
 */
export async function parseAppleHealth(file: File): Promise<Run[]> {
  const runs: Run[] = []
  let buffer = ''

  for await (const chunk of file.stream().pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let openStart: number

    while ((openStart = buffer.indexOf('<Workout ')) >= 0) {
      buffer = buffer.slice(openStart)
      const closeTagIndex = buffer.indexOf('</Workout>')
      const openEnd = buffer.indexOf('>')
      if (openEnd < 0) break

      const isSelfClosing = buffer[openEnd - 1] === '/'
      if (!isSelfClosing && closeTagIndex < 0) break

      const recordLength = isSelfClosing ? openEnd + 1 : closeTagIndex + '</Workout>'.length
      const workout = parseSafeXml(buffer.slice(0, recordLength)).documentElement
      buffer = buffer.slice(recordLength)

      if (workout.getAttribute('workoutActivityType') !== 'HKWorkoutActivityTypeRunning') {
        continue
      }

      const distanceStat = getElementsByTag(workout, 'WorkoutStatistics').find(
        (stat) => stat.getAttribute('type') === 'HKQuantityTypeIdentifierDistanceWalkingRunning',
      )
      const distanceUnit =
        distanceStat?.getAttribute('unit') ?? workout.getAttribute('totalDistanceUnit') ?? ''
      const durationUnit = workout.getAttribute('durationUnit') ?? ''

      const distanceFactor = DISTANCE_TO_KM[distanceUnit] ?? 0
      const durationFactor = DURATION_TO_SECONDS[durationUnit] ?? 0

      const seconds = Number(workout.getAttribute('duration')) * durationFactor
      const km =
        Number(distanceStat?.getAttribute('sum') ?? workout.getAttribute('totalDistance')) *
        distanceFactor

      if (!seconds || !km) continue

      const lap: Lap = [km, seconds, null, null, null, LAP_MODE.unclassified]
      runs.push({
        name: 'Apple Health run',
        date: extractIsoDate(workout.getAttribute('startDate') ?? undefined),
        laps: [lap],
      })

      if (runs.length > LAP_LIMITS.maxSessionsPerImport) runs.shift()
    }

    if (openStart < 0) buffer = buffer.slice(-10)
    if (buffer.length > MAX_RECORD_BUFFER_CHARS) {
      throw new Error('Workout record too large.')
    }
  }

  if (!runs.length) {
    throw new Error('No Apple Health runs with duration and distance found.')
  }
  return runs
}
