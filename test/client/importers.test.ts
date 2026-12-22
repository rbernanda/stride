import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapFitIntensityToLapMode } from '../../dist/client/importers/fit.js'
import { buildLapsFromGpxPoints, type GpxPoint } from '../../dist/client/importers/gpx.js'
import { mapTcxIntensityToLapMode } from '../../dist/client/importers/tcx.js'
import { LAP_MODE } from '../../dist/shared/workout.js'

const DEG_TO_RAD = Math.PI / 180

test('FIT intensity values map accurately to Stride lap modes', () => {
  assert.equal(mapFitIntensityToLapMode('active'), LAP_MODE.work)
  assert.equal(mapFitIntensityToLapMode(0), LAP_MODE.work)
  assert.equal(mapFitIntensityToLapMode('interval'), LAP_MODE.work)
  assert.equal(mapFitIntensityToLapMode(5), LAP_MODE.work)
  assert.equal(mapFitIntensityToLapMode('rest'), LAP_MODE.recovery)
  assert.equal(mapFitIntensityToLapMode('recovery'), LAP_MODE.recovery)
  assert.equal(mapFitIntensityToLapMode(1), LAP_MODE.recovery)
  assert.equal(mapFitIntensityToLapMode('warmup'), LAP_MODE.warmUp)
  assert.equal(mapFitIntensityToLapMode(2), LAP_MODE.warmUp)
  assert.equal(mapFitIntensityToLapMode('cooldown'), LAP_MODE.coolDown)
  assert.equal(mapFitIntensityToLapMode(3), LAP_MODE.coolDown)
  assert.equal(mapFitIntensityToLapMode('other'), LAP_MODE.unclassified)
  assert.equal(mapFitIntensityToLapMode(undefined), LAP_MODE.unclassified)
})

test('TCX intensity tags map accurately to Stride lap modes', () => {
  assert.equal(mapTcxIntensityToLapMode('Active'), LAP_MODE.work)
  assert.equal(mapTcxIntensityToLapMode('Resting'), LAP_MODE.recovery)
  assert.equal(mapTcxIntensityToLapMode('Warmup'), LAP_MODE.warmUp)
  assert.equal(mapTcxIntensityToLapMode('Cooldown'), LAP_MODE.coolDown)
  assert.equal(mapTcxIntensityToLapMode(undefined), LAP_MODE.unclassified)
})

test('GPX point builder averages extensions and auto-splits long single-segment runs into 1 km laps', () => {
  const startMs = Date.parse('2026-06-01T06:00:00Z')
  // ~0.0045 deg longitude at equator is ~0.500 km per step -> 5 steps = ~2.50 km
  const points: GpxPoint[] = Array.from({ length: 6 }, (_, i) => ({
    latRad: 0,
    lonRad: i * 0.0045 * DEG_TO_RAD,
    timestampMs: startMs + i * 150_000,
    hr: 150 + i * 4,
    spm: 176 + i * 2,
    power: 210 + i * 5,
  }))

  const autoLaps = buildLapsFromGpxPoints(points, true)
  assert.equal(autoLaps.length, 3)
  assert.ok(Math.abs(autoLaps[0][0] - 1) < 0.02)
  assert.ok(Math.abs(autoLaps[1][0] - 1) < 0.02)
  assert.ok(Math.abs(autoLaps[2][0] - 0.5) < 0.02)
  assert.equal(autoLaps[0][1], 300)
  assert.equal(autoLaps[1][1], 300)
  assert.equal(autoLaps[2][1], 150)
  assert.ok(autoLaps[0][2] !== null && autoLaps[2][2] !== null && autoLaps[2][2] > autoLaps[0][2])
  assert.ok(autoLaps[0][3] !== null && autoLaps[0][3] >= 176)
  assert.ok(autoLaps[0][4] !== null && autoLaps[0][4] >= 210)

  const singleLap = buildLapsFromGpxPoints(points, false)
  assert.equal(singleLap.length, 1)
  assert.ok(Math.abs(singleLap[0][0] - 2.5) < 0.03)
  assert.equal(singleLap[0][1], 750)
})
