import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrange, createPacerWorkout, selectMainEfforts } from '../../dist/shared/arrangement.js'
import {
  formatDistance,
  formatDuration,
  formatPace,
  parseMinutesSeconds,
  slugifyFilename,
} from '../../dist/shared/format.js'
import { DEFAULT_SETTINGS, suggestAutoMix, type Settings } from '../../dist/shared/music.js'
import { LAP_MODE, sessionsSchema, validateLaps, type Lap } from '../../dist/shared/workout.js'

const makeLap = (mode: number): Lap => [1, 300, 152, 180, 170, mode]
const intervals: Lap[] = [4, 3, 2, 3, 2, 3, 5, 2].map(makeLap)
const baseSettings: Settings = {
  ...DEFAULT_SETTINGS,
  genre: 0,
  energy: 0,
  timing: 0,
  voice: 1,
  bass: 1,
  length: 1,
}

test('only efforts before cool-down contribute to duration and beat map', () => {
  const result = arrange(intervals, selectMainEfforts(intervals), baseSettings)
  assert.deepEqual(
    result.parts.map((part) => part.i),
    [2, 4],
  )
  assert.equal(result.parts[0].mode, LAP_MODE.work)
  assert.equal(result.sum, 600)
  assert.equal(result.parts[0].tempo, 145)
  assert.ok(Math.abs(result.duration - 62) < 0.5)
})

test('untagged runs are selectable and missing metrics fall back to genre tempo', () => {
  const laps = validateLaps([[0.8, 315, null, null, null, 0]])
  assert.deepEqual(selectMainEfforts(laps), [true])
  assert.equal(arrange(laps, [true], { ...baseSettings, genre: 1 }).parts[0].tempo, 172)
})

test('invalid imports cannot reach the renderer', () => {
  for (const input of [
    null,
    [],
    [[null, 30, 100, 180, 0, 2]],
    [[1, 0, 120, 180, 0, 2]],
    Array(601).fill(makeLap(2)),
  ]) {
    assert.throws(() => validateLaps(input))
  }
})

test('heart rate, cadence and fixed modes use distinct tempos', () => {
  assert.deepEqual(
    [1, 2, 3].map(
      (timing) => arrange([makeLap(2)], [true], { ...baseSettings, timing }).parts[0].tempo,
    ),
    [180, 152, 145],
  )
})

test('invalid mode and missing fields fail at import', () => {
  assert.throws(() => validateLaps([[1, 300, null, null, null, null]]))
  assert.throws(() => validateLaps([[1, 300, null, null, null, 1.5]]))
  for (const meta of [{ date: '2026-01-01' }, { name: 'Run', date: '2026-02-30' }]) {
    assert.equal(sessionsSchema.safeParse([{ ...meta, laps: [makeLap(2)] }]).success, false)
  }
})

test('deterministic auto-mix adapts style and energy to workout effort', () => {
  const fastLaps: Lap[] = [
    [1, 230, 178, 190, 240, LAP_MODE.work],
    [0.2, 60, 145, 140, 100, LAP_MODE.recovery],
    [1, 228, 182, 192, 248, LAP_MODE.work],
  ]
  const easyLaps: Lap[] = [[5, 2050, 128, 162, 120, LAP_MODE.unclassified]]

  const fastMix = suggestAutoMix(fastLaps, [true, true, true])
  const easyMix = suggestAutoMix(easyLaps, [true])
  assert.equal(fastMix.energy, 0)
  assert.equal(easyMix.energy, 2)
  assert.notEqual(fastMix.genre, easyMix.genre)
})

test('createPacerWorkout generates valid structured laps locked to target cadence', () => {
  const session = createPacerWorkout({
    name: 'Track 4×2m',
    date: '2026-06-01',
    warmUpSec: 300,
    reps: 4,
    workSec: 120,
    workCadenceSpm: 184,
    workPaceSecPerKm: 250,
    recoverySec: 60,
    coolDownSec: 240,
  })
  // 1 warmUp + 4 work + 3 recoveries + 1 coolDown = 9 laps
  assert.equal(session.laps.length, 9)
  assert.equal(session.laps[0][5], LAP_MODE.warmUp)
  assert.equal(session.laps[1][3], 184)
  assert.equal(session.laps[1][5], LAP_MODE.work)
  assert.equal(session.laps[2][5], LAP_MODE.recovery)
  assert.equal(session.laps[8][5], LAP_MODE.coolDown)
})

test('duration, pace and filename helpers handle boundary values', () => {
  assert.equal(formatDuration(0), '0:00')
  assert.equal(formatDuration(65), '1:05')
  assert.equal(formatDuration(300), '5:00')
  assert.equal(formatDistance(1.609344, 'km'), '1.61 km')
  assert.equal(formatDistance(1.609344, 'mi'), '1.00 mi')
  assert.equal(formatPace(1, 285), '4:45 /km')
  assert.equal(formatPace(1.609344, 480, 'mi'), '8:00 /mi')
  assert.equal(formatPace(0, 300), '—')
  assert.equal(
    slugifyFilename('Hill Repeats!', 'Hip-hop / trap', 'wav'),
    'hill-repeats-hip-hop-trap.wav',
  )
  assert.equal(parseMinutesSeconds('2:30'), 150)
  assert.equal(parseMinutesSeconds('0:00'), 0)
  assert.ok(Number.isNaN(parseMinutesSeconds('2:60')))
  assert.ok(Number.isNaN(parseMinutesSeconds('bad')))
})
