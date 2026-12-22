import { LAP_MODE, type Lap } from '../../shared/workout.js'
import { extractIsoDate, getElementsByTag, readTagText } from './xml.js'

const DEG_TO_RAD = Math.PI / 180
const EARTH_DIAMETER_KM = 12_742
const AUTO_SPLIT_KM = 1
const MIN_AUTO_SPLIT_TOTAL_KM = 1.25
const MIN_TAIL_SPLIT_KM = 0.05

export interface GpxPoint {
  latRad: number
  lonRad: number
  timestampMs: number
  hr: number | null
  spm: number | null
  power: number | null
}

export function haversineDistanceKm(
  lat1Rad: number,
  lon1Rad: number,
  lat2Rad: number,
  lon2Rad: number,
): number {
  const h =
    Math.sin((lat2Rad - lat1Rad) / 2) ** 2 +
    Math.cos(lat2Rad) * Math.cos(lat1Rad) * Math.sin((lon2Rad - lon1Rad) / 2) ** 2
  return EARTH_DIAMETER_KM * Math.asin(Math.sqrt(Math.min(1, h)))
}

function readPositiveNumber(element: Element, tagNames: readonly string[]): number | null {
  for (const tag of tagNames) {
    const raw = readTagText(element, tag)
    if (!raw) continue
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return null
}

function averageMetric(sum: number, count: number): number | null {
  return count > 0 ? Math.round(sum / count) : null
}

function buildLapFromSlice(
  distanceKm: number,
  durationSec: number,
  hrSum: number,
  hrCount: number,
  spmSum: number,
  spmCount: number,
  powerSum: number,
  powerCount: number,
): Lap {
  return [
    distanceKm,
    durationSec,
    averageMetric(hrSum, hrCount),
    averageMetric(spmSum, spmCount),
    averageMetric(powerSum, powerCount),
    LAP_MODE.unclassified,
  ]
}

/**
 * Converts an ordered sequence of timed GPX points into either a single lap
 * or automatic 1 km splits when `autoSplit` is enabled and the segment is long enough.
 */
export function buildLapsFromGpxPoints(points: GpxPoint[], autoSplit: boolean): Lap[] {
  if (points.length < 2) {
    throw new Error('GPX needs at least two timed points per segment.')
  }

  const stepDistances: number[] = [0]
  let totalDistanceKm = 0
  for (let i = 1; i < points.length; i++) {
    const d = haversineDistanceKm(
      points[i - 1].latRad,
      points[i - 1].lonRad,
      points[i].latRad,
      points[i].lonRad,
    )
    stepDistances.push(d)
    totalDistanceKm += d
  }

  const shouldSplit = autoSplit && points.length >= 3 && totalDistanceKm >= MIN_AUTO_SPLIT_TOTAL_KM

  if (!shouldSplit) {
    let hrSum = 0
    let hrCount = 0
    let spmSum = 0
    let spmCount = 0
    let powerSum = 0
    let powerCount = 0

    for (const pt of points) {
      if (pt.hr !== null) {
        hrSum += pt.hr
        hrCount++
      }
      if (pt.spm !== null) {
        spmSum += pt.spm
        spmCount++
      }
      if (pt.power !== null) {
        powerSum += pt.power
        powerCount++
      }
    }

    return [
      buildLapFromSlice(
        totalDistanceKm,
        (points[points.length - 1].timestampMs - points[0].timestampMs) / 1000,
        hrSum,
        hrCount,
        spmSum,
        spmCount,
        powerSum,
        powerCount,
      ),
    ]
  }

  interface SplitBucket {
    distanceKm: number
    startMs: number
    endMs: number
    hrSum: number
    hrCount: number
    spmSum: number
    spmCount: number
    powerSum: number
    powerCount: number
  }

  const buckets: SplitBucket[] = []
  let completedDistanceKm = 0
  let current: SplitBucket = {
    distanceKm: 0,
    startMs: points[0].timestampMs,
    endMs: points[0].timestampMs,
    hrSum: points[0].hr ?? 0,
    hrCount: points[0].hr !== null ? 1 : 0,
    spmSum: points[0].spm ?? 0,
    spmCount: points[0].spm !== null ? 1 : 0,
    powerSum: points[0].power ?? 0,
    powerCount: points[0].power !== null ? 1 : 0,
  }

  for (let i = 1; i < points.length; i++) {
    const pt = points[i]
    current.distanceKm += stepDistances[i]
    current.endMs = pt.timestampMs
    if (pt.hr !== null) {
      current.hrSum += pt.hr
      current.hrCount++
    }
    if (pt.spm !== null) {
      current.spmSum += pt.spm
      current.spmCount++
    }
    if (pt.power !== null) {
      current.powerSum += pt.power
      current.powerCount++
    }

    const remainingDistance = totalDistanceKm - (completedDistanceKm + current.distanceKm)
    if (
      current.distanceKm >= AUTO_SPLIT_KM &&
      current.endMs > current.startMs &&
      i < points.length - 1 &&
      remainingDistance >= MIN_TAIL_SPLIT_KM
    ) {
      buckets.push(current)
      completedDistanceKm += current.distanceKm
      current = {
        distanceKm: 0,
        startMs: pt.timestampMs,
        endMs: pt.timestampMs,
        hrSum: 0,
        hrCount: 0,
        spmSum: 0,
        spmCount: 0,
        powerSum: 0,
        powerCount: 0,
      }
    }
  }

  if (current.endMs > current.startMs) {
    buckets.push(current)
  } else if (buckets.length > 0 && current.distanceKm > 0) {
    const last = buckets[buckets.length - 1]
    last.distanceKm += current.distanceKm
    last.endMs = current.endMs
    last.hrSum += current.hrSum
    last.hrCount += current.hrCount
    last.spmSum += current.spmSum
    last.spmCount += current.spmCount
    last.powerSum += current.powerSum
    last.powerCount += current.powerCount
  }

  return buckets.map((bucket) =>
    buildLapFromSlice(
      bucket.distanceKm,
      (bucket.endMs - bucket.startMs) / 1000,
      bucket.hrSum,
      bucket.hrCount,
      bucket.spmSum,
      bucket.spmCount,
      bucket.powerSum,
      bucket.powerCount,
    ),
  )
}

export function parseGpx(doc: Document) {
  return getElementsByTag(doc, 'trk').map((track) => {
    const segments = getElementsByTag(track, 'trkseg')
    const autoSplit = segments.length === 1
    return {
      name: readTagText(track, 'name') || 'GPS route',
      date: extractIsoDate(readTagText(track, 'time')),
      laps: segments.flatMap((segment) => {
        const pointElements = getElementsByTag(segment, 'trkpt')
        if (pointElements.length < 2) {
          throw new Error('GPX needs at least two timed points per segment.')
        }

        const points: GpxPoint[] = []
        let endTimeMs = 0

        for (const [index, point] of pointElements.entries()) {
          const latRad = Number(point.getAttribute('lat') ?? Number.NaN) * DEG_TO_RAD
          const lonRad = Number(point.getAttribute('lon') ?? Number.NaN) * DEG_TO_RAD
          const timestampMs = Date.parse(readTagText(point, 'time') ?? '')

          if (
            !Number.isFinite(timestampMs) ||
            !(Math.abs(latRad) <= Math.PI / 2 && Math.abs(lonRad) <= Math.PI) ||
            (index > 0 && timestampMs < endTimeMs)
          ) {
            throw new Error('Invalid GPX coordinates or timestamps.')
          }

          const hr = readPositiveNumber(point, ['hr'])
          const rawCadence = readPositiveNumber(point, ['cad', 'cadence'])
          const spm = rawCadence !== null ? (rawCadence <= 120 ? rawCadence * 2 : rawCadence) : null
          const power = readPositiveNumber(point, ['power', 'watts'])

          points.push({ latRad, lonRad, timestampMs, hr, spm, power })
          endTimeMs = timestampMs
        }

        return buildLapsFromGpxPoints(points, autoSplit)
      }),
    }
  })
}
