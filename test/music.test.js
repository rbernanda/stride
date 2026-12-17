import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validate, arrange, mainEfforts } from '../src/client/arrangement.js'
import { render } from '../src/client/render.js'
const lap = (mode) => [1, 300, 152, 180, 170, mode]
const intervals = [4, 3, 2, 3, 2, 3, 5, 2].map(lap)
const settings = { genre: 0, energy: 0, timing: 0, voice: 1, bass: 1, length: 1 }
test('only efforts before cool-down contribute to duration and beat map', () => {
  const result = arrange(intervals, mainEfforts(intervals), settings)
  assert.deepEqual(
    result.parts.map((x) => x.i),
    [2, 4],
  )
  assert.equal(result.sum, 600)
  assert.equal(result.parts[0].tempo, 145)
  assert.ok(Math.abs(result.duration - 62) < 0.5)
})
test('untagged runs are selectable and missing metrics fall back to genre tempo', () => {
  const laps = validate([[0.8, 315, null, null, null, 0]])
  assert.deepEqual(mainEfforts(laps), [true])
  assert.equal(arrange(laps, [true], { ...settings, genre: 1 }).parts[0].tempo, 172)
})
test('invalid imports cannot reach the renderer', () => {
  for (const input of [
    null,
    [],
    [[null, 30, 100, 180, 0, 2]],
    [[1, 0, 120, 180, 0, 2]],
    Array(601).fill(lap(2)),
  ])
    assert.throws(() => validate(input))
})
test('heart rate, cadence and fixed modes use distinct tempos', () => {
  assert.deepEqual(
    [1, 2, 3].map((timing) => arrange([lap(2)], [true], { ...settings, timing }).parts[0].tempo),
    [180, 152, 145],
  )
})
test('offline synthesis produces reproducible, audible stereo PCM', () => {
  const plan = arrange([lap(2)], [true], settings)
  plan.parts[0].duration = 2
  plan.duration = 4
  const wav = Buffer.from(render(plan, []))
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt32LE(24), 32000)
  assert.equal(wav.length, 44 + 4 * 32000 * 4)
  assert.ok(wav.subarray(44).some((x) => x))
  assert.deepEqual(wav, Buffer.from(render(plan, [])))
})
