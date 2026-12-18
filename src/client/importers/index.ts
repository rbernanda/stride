import { sessionsSchema, type WorkoutSession } from '../../shared/workout.js'
import { parseAppleHealth } from './apple-health.js'
import { parseFit } from './fit.js'
import { parseGpx } from './gpx.js'
import { parseTcx } from './tcx.js'
import { parseSafeXml } from './xml.js'

const MAX_XML_FILE_BYTES = 1_000_000_000
const MAX_STANDARD_FILE_BYTES = 10_000_000

async function parseFileByExtension(file: File, ext: string | undefined): Promise<unknown> {
  switch (ext) {
    case 'xml':
      return parseAppleHealth(file)
    case 'fit':
      return parseFit(file)
    case 'gpx':
      return parseGpx(parseSafeXml(await file.text()))
    case 'tcx':
      return parseTcx(parseSafeXml(await file.text()))
    default:
      return JSON.parse(await file.text())
  }
}

export async function importRuns(file: File): Promise<WorkoutSession[]> {
  const ext = file.name.toLowerCase().split('.').pop()
  const maxBytes = ext === 'xml' ? MAX_XML_FILE_BYTES : MAX_STANDARD_FILE_BYTES
  if (file.size > maxBytes) {
    throw new Error('File too large.')
  }

  const rawData = await parseFileByExtension(file, ext)
  const parsed = sessionsSchema.safeParse(rawData)
  if (!parsed.success) {
    throw new Error('Expected 1–200 activities with valid dates, names and lap data.')
  }
  return parsed.data
}
