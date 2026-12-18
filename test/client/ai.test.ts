import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildMixPrompt,
  parseMix,
  resolveAiEndpoint,
  suggestMix,
} from '../../dist/client/services/ai.js'
import { arrange } from '../../dist/shared/arrangement.js'
import type { Settings } from '../../dist/shared/music.js'
import type { Lap } from '../../dist/shared/workout.js'

const sampleLap: Lap = [1, 300, 152, 180, 170, 2]
const settings: Settings = { genre: 0, energy: 0, timing: 0, voice: 1, bass: 1, length: 1 }

test('AI output is restricted to supported menu choices and strips reasoning blocks', () => {
  assert.deepEqual(
    parseMix(
      '<think>analyzing pace</think>\n```json\n{"genre":"House","energy":"Steady","bass":"Light"}\n```',
    ),
    { genre: 2, energy: 1, bass: 2 },
  )
  assert.throws(() => parseMix('{"genre":"invalid","energy":"Steady","bass":"Light"}'))
})

test('AI endpoint rejects non-HTTPS remote URLs and URLs with credentials or queries', async () => {
  await assert.rejects(
    suggestMix(
      'http://example.org/v1',
      'test',
      'test',
      arrange([sampleLap], [true], settings),
      new AbortController().signal,
    ),
    /HTTPS/,
  )
  assert.throws(() => resolveAiEndpoint('https://user:pass@example.org/v1', 'model'))
  assert.throws(() => resolveAiEndpoint('https://example.org/v1?foo=bar', 'model'))
  assert.equal(resolveAiEndpoint('http://127.0.0.1:11434/v1/', 'local-model').isLocal, true)
})

test('AI prompt omits all workout metrics when plan is null (Strava isolation)', () => {
  const genericPrompt = buildMixPrompt(null)
  assert.match(genericPrompt, /running soundtrack/)
  assert.doesNotMatch(genericPrompt, /Run:/)

  const runPrompt = buildMixPrompt(arrange([sampleLap], [true], settings))
  assert.match(runPrompt, /"sections":1/)
  assert.match(runPrompt, /"minutes":5/)
  assert.match(runPrompt, /"secondsPerKm":300/)
})
