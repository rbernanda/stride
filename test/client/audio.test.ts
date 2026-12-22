import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { render, renderTrack, WAVEFORM_PEAK_COUNT } from '../../dist/client/audio/render.js'
import { synthesizeVocalChops } from '../../dist/client/audio/synth.js'
import { arrange, selectMainEfforts } from '../../dist/shared/arrangement.js'
import { DEFAULT_SETTINGS, type Settings } from '../../dist/shared/music.js'
import { LAP_MODE, validateLaps, type Lap } from '../../dist/shared/workout.js'

const makeLap = (mode: number): Lap => [1, 300, 152, 180, 170, mode]
const baseSettings: Settings = {
  ...DEFAULT_SETTINGS,
  genre: 0,
  energy: 0,
  timing: 0,
  voice: 1,
  bass: 1,
  length: 1,
}

function measureWavRms(wav: ArrayBuffer): number {
  const pcm = new Int16Array(wav, 44)
  let sumSquares = 0
  for (let i = 0; i < pcm.length; i++) {
    sumSquares += pcm[i] * pcm[i]
  }
  return Math.sqrt(sumSquares / Math.max(1, pcm.length))
}

test('offline synthesis produces reproducible, audible stereo PCM and waveform peaks', () => {
  const plan = arrange([makeLap(2)], [true], baseSettings)
  plan.parts[0].duration = 2
  plan.duration = 4

  const { wav: rawWav, peaks } = renderTrack(plan, [])
  const wav = Buffer.from(rawWav)
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt32LE(24), 32_000)
  assert.equal(wav.length, 44 + 4 * 32_000 * 4)
  assert.ok(wav.subarray(44).some((byte) => byte !== 0))
  assert.deepEqual(wav, Buffer.from(render(plan, [])))
  assert.equal(peaks.length, WAVEFORM_PEAK_COUNT)
  assert.ok(peaks.every((p) => Number.isFinite(p) && p >= 0 && p <= 1))
  assert.ok(peaks.some((p) => p > 0.5))
})

test('lap modes shape musical energy (work > recovery > cool-down) and mood/key alter output', () => {
  const rmsForMode = (mode: number) => {
    const plan = arrange([makeLap(mode)], [true], { ...baseSettings, genre: 2, voice: 1 })
    plan.parts[0].duration = 6
    plan.duration = 8
    return measureWavRms(render(plan, []))
  }

  const workRms = rmsForMode(LAP_MODE.work)
  const recoveryRms = rmsForMode(LAP_MODE.recovery)
  const coolDownRms = rmsForMode(LAP_MODE.coolDown)
  assert.ok(workRms > recoveryRms, `Expected work (${workRms}) > recovery (${recoveryRms})`)
  assert.ok(
    recoveryRms > coolDownRms,
    `Expected recovery (${recoveryRms}) > coolDown (${coolDownRms})`,
  )

  const drivingPlan = arrange([makeLap(2)], [true], { ...baseSettings, mood: 0, key: 0 })
  const darkKeyPlan = arrange([makeLap(2)], [true], { ...baseSettings, mood: 2, key: 2 })
  drivingPlan.parts[0].duration = 4
  drivingPlan.duration = 6
  darkKeyPlan.parts[0].duration = 4
  darkKeyPlan.duration = 6
  assert.notDeepEqual(Buffer.from(render(drivingPlan, [])), Buffer.from(render(darkKeyPlan, [])))
})

test('one beat per lap cannot exhaust render memory', () => {
  const rows = validateLaps(Array(600).fill([1, 300, 120, 40, 110, 0]))
  const plan = arrange(rows, selectMainEfforts(rows), { ...baseSettings, timing: 1 })
  assert.equal(plan.duration, 902)
  assert.equal(plan.tooLong, true)
  assert.throws(() => render(plan, []), /fewer laps/)
})

test('all genres and vocal modes produce bit-exact deterministic WAV output', () => {
  const expectedHashes: Record<string, string> = {
    '0-0': '2e5b67d8fba474aceb8fd2305da59fb3094111f0310f65efb3e0623fec43ebdb',
    '0-1': '3f4355c71d66fa883d8462850b2f3ba53e382ccad369f934030ea16637cc9eb4',
    '1-0': '4f51361a5b01942a51ede98d7ddbd70d331681e747b62a45af53f8f514df0c59',
    '1-1': '27387b810d99e6c31b79dd69a5160967e19a9df547564b71ba8e114be6d23c53',
    '2-0': '559c5a114b89837fccee6de4e050ee0e5dd3e4ec649875563d7d8d9f8adbe74f',
    '2-1': '3227471b32c5ce823c47ebc782f959997a77f4e7b19eaefdd8d8b839ed80c3c1',
    '3-0': '4f652c1090446c016c307e81f253d5d477553958c0b112524320ec5c7e7a83b4',
    '3-1': 'c8325d41fbbe8f2a70bd096bfa1c62e5af625369ac25d798045b5ddf68e01d01',
    '4-0': '06bbe1df950495389e875c5019b6e022922c224544f3d2df143e9871fb24ae43',
    '4-1': '9792e58bb41ace8e0939e393886e80952ee8032966c19d47ee8416f9cc52c838',
  }

  const voices = synthesizeVocalChops()
  for (const genre of [0, 1, 2, 3, 4]) {
    for (const voice of [0, 1]) {
      const plan = arrange([makeLap(2)], [true], { ...baseSettings, genre, voice })
      plan.parts[0].duration = 4
      plan.duration = 6
      const wav = Buffer.from(render(plan, voice ? [] : voices))
      const hash = createHash('sha256').update(wav).digest('hex')
      assert.equal(hash, expectedHashes[`${genre}-${voice}`])
    }
  }
})

test('variation seed produces deterministic, distinct remixes for the same run and settings', () => {
  const voices = synthesizeVocalChops()
  const basePlan = arrange([makeLap(2)], [true], { ...baseSettings, genre: 2, voice: 0 }, 0)
  basePlan.parts[0].duration = 4
  basePlan.duration = 6

  const remix1A = arrange([makeLap(2)], [true], { ...baseSettings, genre: 2, voice: 0 }, 1)
  remix1A.parts[0].duration = 4
  remix1A.duration = 6

  const remix1B = arrange([makeLap(2)], [true], { ...baseSettings, genre: 2, voice: 0 }, 1)
  remix1B.parts[0].duration = 4
  remix1B.duration = 6

  const baseWav = Buffer.from(render(basePlan, voices))
  const remixWavA = Buffer.from(render(remix1A, voices))
  const remixWavB = Buffer.from(render(remix1B, voices))

  assert.notDeepEqual(baseWav, remixWavA)
  assert.deepEqual(remixWavA, remixWavB)
})
