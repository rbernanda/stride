import { sessions, type Run, type Lap } from './model.js'

const tags = (node: Document | Element, tag: string) =>
  Array.from(node.getElementsByTagNameNS('*', tag))
const read = (node: Element, tag: string) => tags(node, tag)[0]?.textContent?.trim()
function date(value: string | undefined) {
  if (!value) throw Error('Missing workout date.')
  return value.slice(0, 10)
}
function tcx(doc: Document) {
  return tags(doc, 'Activity').map((activity) => {
    const laps = tags(activity, 'Lap')
    return {
      name: activity.getAttribute('Sport') || 'TCX activity',
      date: date(read(activity, 'Id') || laps[0]?.getAttribute('StartTime') || undefined),
      laps: laps.map((l) => {
        const hr = tags(l, 'AverageHeartRateBpm')[0]
        const cadence = Number(read(l, 'AvgRunCadence'))
        return [
          Number(read(l, 'DistanceMeters')) / 1000,
          Number(read(l, 'TotalTimeSeconds')),
          hr ? Number(read(hr, 'Value')) : null,
          cadence ? cadence * 2 : null,
          Number(read(l, 'AvgWatts')) || null,
          0,
        ]
      }),
    }
  })
}
function gpx(doc: Document) {
  return tags(doc, 'trk').map((track) => {
    const segments = tags(track, 'trkseg')
    return {
      name: read(track, 'name') || 'GPS route',
      date: date(read(track, 'time')),
      laps: segments.map((segment) => {
        const points = tags(segment, 'trkpt')
        if (points.length < 2) throw Error('GPX needs at least two timed points per segment.')
        const rad = Math.PI / 180
        let distance = 0,
          prevLat = 0,
          prevLon = 0,
          start = 0,
          end = 0
        for (const [i, point] of points.entries()) {
          const lat = Number(point.getAttribute('lat') ?? NaN) * rad,
            lon = Number(point.getAttribute('lon') ?? NaN) * rad
          const time = Date.parse(read(point, 'time') ?? '')
          if (
            !Number.isFinite(time) ||
            !(Math.abs(lat) <= Math.PI / 2 && Math.abs(lon) <= Math.PI) ||
            (i && time < end)
          )
            throw Error('Invalid GPX coordinates or timestamps.')
          if (i) {
            const h =
              Math.sin((lat - prevLat) / 2) ** 2 +
              Math.cos(lat) * Math.cos(prevLat) * Math.sin((lon - prevLon) / 2) ** 2
            distance += 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
          } else start = time
          prevLat = lat
          prevLon = lon
          end = time
        }
        return [distance, (end - start) / 1000, null, null, null, 0]
      }),
    }
  })
}
async function fit(file: File) {
  const { default: FitParser } = await import('fit-file-parser')
  const result = await new FitParser({ force: false, strict: true }).parseAsync(
    await file.arrayBuffer(),
  )
  const rows = result.laps?.length ? result.laps : result.sessions
  if (!rows?.length) throw Error('No laps or sessions in FIT file.')
  return [
    {
      name: 'FIT activity',
      date: date(rows[0].start_time?.toISOString()),
      laps: rows.map((l) => [
        (l.total_distance ?? 0) / 1000,
        l.total_timer_time ?? l.total_elapsed_time,
        l.avg_heart_rate ?? null,
        l.sport === 'running' && l.avg_cadence ? l.avg_cadence * 2 : null,
        l.avg_power ?? null,
        0,
      ]),
    },
  ]
}

// Parse only workout summaries, keeping large Apple Health exports out of the DOM.
async function apple(file: File) {
  const runs: Run[] = []
  let buffer = ''
  for await (const chunk of file.stream().pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let begin
    while ((begin = buffer.indexOf('<Workout ')) >= 0) {
      buffer = buffer.slice(begin)
      const end = buffer.indexOf('</Workout>')
      const opening = buffer.indexOf('>')
      if (opening < 0) break
      const selfClosing = buffer[opening - 1] === '/'
      if (!selfClosing && end < 0) break
      const size = selfClosing ? opening + 1 : end + 10
      const workout = xml(buffer.slice(0, size)).documentElement
      buffer = buffer.slice(size)
      if (workout.getAttribute('workoutActivityType') !== 'HKWorkoutActivityTypeRunning') continue
      const stat = tags(workout, 'WorkoutStatistics').find(
        (v) => v.getAttribute('type') === 'HKQuantityTypeIdentifierDistanceWalkingRunning',
      )
      const unit = stat?.getAttribute('unit') ?? workout.getAttribute('totalDistanceUnit')
      const factor = unit === 'mi' ? 1.609344 : unit === 'km' ? 1 : unit === 'm' ? 0.001 : 0
      const duration = workout.getAttribute('durationUnit')
      const seconds =
        Number(workout.getAttribute('duration')) *
        (duration === 'min' ? 60 : duration === 's' ? 1 : duration === 'hr' ? 3600 : 0)
      const km = Number(stat?.getAttribute('sum') ?? workout.getAttribute('totalDistance')) * factor
      if (!seconds || !km) continue
      const lap: Lap = [km, seconds, null, null, null, 0]
      runs.push({
        name: 'Apple Health run',
        date: date(workout.getAttribute('startDate') ?? undefined),
        laps: [lap],
      })
      if (runs.length > 200) runs.shift()
    }
    if (begin < 0) buffer = buffer.slice(-10)
    if (buffer.length > 5000000) throw Error('Workout record too large.')
  }
  if (!runs.length) throw Error('No Apple Health runs with duration and distance found.')
  return runs
}
function xml(source: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('Unsupported XML declarations.')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (tags(doc, 'parsererror').length) throw Error('Invalid workout XML.')
  return doc
}
export async function importRuns(file: File) {
  const ext = file.name.toLowerCase().split('.').pop()
  if (file.size > (ext === 'xml' ? 1_000_000_000 : 10_000_000)) throw Error('File too large.')
  const data: unknown =
    ext === 'xml'
      ? await apple(file)
      : ext === 'fit'
        ? await fit(file)
        : ext === 'gpx'
          ? gpx(xml(await file.text()))
          : ext === 'tcx'
            ? tcx(xml(await file.text()))
            : JSON.parse(await file.text())
  const parsed = sessions.safeParse(data)
  if (!parsed.success)
    throw Error('Expected 1–200 activities with valid dates, names and lap data.')
  return parsed.data
}
