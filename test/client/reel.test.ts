import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeReelWindow } from '../../dist/client/services/reel-export.js'
import { arrange } from '../../dist/shared/arrangement.js'
import { DEFAULT_SETTINGS, type Settings } from '../../dist/shared/music.js'
import { LAP_MODE, type Lap } from '../../dist/shared/workout.js'

const settings: Settings = {
  ...DEFAULT_SETTINGS,
  genre: 2,
  energy: 0,
  length: 0, // 150s
}

const workoutLaps: Lap[] = [
  [1, 360, 132, 164, 140, LAP_MODE.warmUp],
  [1, 250, 174, 184, 235, LAP_MODE.work],
  [0.5, 180, 142, 152, 120, LAP_MODE.recovery],
  [1, 240, 186, 188, 260, LAP_MODE.work],
  [1, 380, 136, 162, 130, LAP_MODE.coolDown],
]

test('computeReelWindow targets peak work effort, playhead, start, or full duration accurately', () => {
  const plan = arrange(
    workoutLaps,
    workoutLaps.map(() => true),
    settings,
  )

  const fullWindow = computeReelWindow(plan, null, 'peak', 20)
  assert.equal(fullWindow.startSec, 0)
  assert.equal(fullWindow.durationSec, plan.duration)

  const startWindow = computeReelWindow(plan, 15, 'start', 40)
  assert.equal(startWindow.startSec, 0)
  assert.equal(startWindow.durationSec, 15)

  const playheadWindow = computeReelWindow(plan, 15, 'playhead', 42)
  assert.equal(playheadWindow.startSec, 42)
  assert.equal(playheadWindow.durationSec, 15)

  // Clamped playhead near end of track
  const clampedPlayhead = computeReelWindow(plan, 30, 'playhead', plan.duration - 5)
  assert.ok(Math.abs(clampedPlayhead.startSec - (plan.duration - 30)) < 0.001)
  assert.equal(clampedPlayhead.durationSec, 30)

  // Peak anchor should jump directly to the highest-effort work lap (index 3, HR 186)
  const peakWindow = computeReelWindow(plan, 15, 'peak', 0)
  assert.equal(peakWindow.startSec, plan.parts[3].start)
  assert.equal(peakWindow.durationSec, 15)
})
