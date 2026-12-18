import { LAP_MODE } from '../../shared/workout.js'
import { extractIsoDate, getElementsByTag, readTagText } from './xml.js'

const DEG_TO_RAD = Math.PI / 180
const EARTH_DIAMETER_KM = 12_742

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

export function parseGpx(doc: Document) {
  return getElementsByTag(doc, 'trk').map((track) => {
    const segments = getElementsByTag(track, 'trkseg')
    return {
      name: readTagText(track, 'name') || 'GPS route',
      date: extractIsoDate(readTagText(track, 'time')),
      laps: segments.map((segment) => {
        const points = getElementsByTag(segment, 'trkpt')
        if (points.length < 2) {
          throw new Error('GPX needs at least two timed points per segment.')
        }

        let distanceKm = 0
        let prevLat = 0
        let prevLon = 0
        let startTimeMs = 0
        let endTimeMs = 0

        for (const [index, point] of points.entries()) {
          const lat = Number(point.getAttribute('lat') ?? Number.NaN) * DEG_TO_RAD
          const lon = Number(point.getAttribute('lon') ?? Number.NaN) * DEG_TO_RAD
          const timestampMs = Date.parse(readTagText(point, 'time') ?? '')

          if (
            !Number.isFinite(timestampMs) ||
            !(Math.abs(lat) <= Math.PI / 2 && Math.abs(lon) <= Math.PI) ||
            (index > 0 && timestampMs < endTimeMs)
          ) {
            throw new Error('Invalid GPX coordinates or timestamps.')
          }

          if (index > 0) {
            distanceKm += haversineDistanceKm(prevLat, prevLon, lat, lon)
          } else {
            startTimeMs = timestampMs
          }

          prevLat = lat
          prevLon = lon
          endTimeMs = timestampMs
        }

        return [
          distanceKm,
          (endTimeMs - startTimeMs) / 1000,
          null,
          null,
          null,
          LAP_MODE.unclassified,
        ]
      }),
    }
  })
}
