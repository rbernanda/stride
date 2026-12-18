import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { render } from '../../dist/client/audio/render.js'
import { synthesizeVocalChops } from '../../dist/client/audio/synth.js'
import { arrange, selectMainEfforts } from '../../dist/shared/arrangement.js'
import type { Settings } from '../../dist/shared/music.js'
import { validateLaps, type Lap } from '../../dist/shared/workout.js'

const makeLap = (mode: number): Lap => [1, 300, 152, 180, 170, mode]
const baseSettings: Settings = { genre: 0, energy: 0, timing: 0, voice: 1, bass: 1, length: 1 }

test('offline synthesis produces reproducible, audible stereo PCM', () => {
  const plan = arrange([makeLap(2)], [true], baseSettings)
  plan.parts[0].duration = 2
  plan.duration = 4

  const wav = Buffer.from(render(plan, []))
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt32LE(24), 32_000)
  assert.equal(wav.length, 44 + 4 * 32_000 * 4)
  assert.ok(wav.subarray(44).some((byte) => byte !== 0))
  assert.deepEqual(wav, Buffer.from(render(plan, [])))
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
    '0-0': 'e490c94593c63613ec1ced638e882b4c01e65ab6279258d00a9201dd1daa032a',
    '0-1': '02c960a373fbc480f2ef35bd666bebe6712123a374839ce335b43218e69c06b9',
    '1-0': '3363305830046a3edfd4c3150c9eca5de79a5bf38164c4bd4c21e74bdf535170',
    '1-1': '6708a4dec1e8e3d7f3ffba5ac4e42a5ece3db95645c640279be51349223192fd',
    '2-0': '7199a0996c3a0c544ff69cd524725380b9e10e80beab604cc9aba676285b8443',
    '2-1': 'd0da18f330fa63d358246d8e7255ebc653bd6c65b6947301fd9a2047a4f503fa',
    '3-0': '8a25738a9c535ab69c527af301e794c7603207fe20ae9d3fc660897be005d2f9',
    '3-1': '09e4cea1347f44c836e80ab1bd1cc9c5aedffe5391240f300afe26a6e425fc4b',
    '4-0': 'f3abf051e7a55d2301515977a54ab9fa3c4ba93d6a6dc298f7db2625487e8c4a',
    '4-1': 'f03ce92f1a8cd25b00490fdd0b95f6a21538ec074eefcd0e52d9ea857f736342',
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
