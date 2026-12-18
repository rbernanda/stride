import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrange, selectMainEfforts } from '../../dist/shared/arrangement.js'
import { formatDuration, parseMinutesSeconds } from '../../dist/shared/format.js'
import type { Settings } from '../../dist/shared/music.js'
import { sessionsSchema, validateLaps, type Lap } from '../../dist/shared/workout.js'

const makeLap = (mode: number): Lap => [1, 300, 152, 180, 170, mode]
const intervals: Lap[] = [4, 3, 2, 3, 2, 3, 5, 2].map(makeLap)
const baseSettings: Settings = { genre: 0, energy: 0, timing: 0, voice: 1, bass: 1, length: 1 }

test('only efforts before cool-down contribute to duration and beat map', () => {
  const result = arrange(intervals, selectMainEfforts(intervals), baseSettings)
  assert.deepEqual(
    result.parts.map((part) => part.i),
    [2, 4],
  )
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

test('duration formatting and minutes:seconds parsing handle boundary values', () => {
  assert.equal(formatDuration(0), '0:00')
  assert.equal(formatDuration(65), '1:05')
  assert.equal(formatDuration(300), '5:00')
  assert.equal(parseMinutesSeconds('2:30'), 150)
  assert.equal(parseMinutesSeconds('0:00'), 0)
  assert.ok(Number.isNaN(parseMinutesSeconds('2:60')))
  assert.ok(Number.isNaN(parseMinutesSeconds('bad')))
})
