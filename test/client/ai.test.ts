import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildMixPrompt,
  parseMix,
  resolveAiEndpoint,
  suggestMix,
} from '../../dist/client/services/ai.js'
import { arrange } from '../../dist/shared/arrangement.js'
import { DEFAULT_SETTINGS, type Settings } from '../../dist/shared/music.js'
import type { Lap } from '../../dist/shared/workout.js'

const sampleLap: Lap = [1, 300, 152, 180, 170, 2]
const settings: Settings = {
  ...DEFAULT_SETTINGS,
  genre: 0,
  energy: 0,
  timing: 0,
  voice: 1,
  bass: 1,
  length: 1,
}

test('AI output accepts minimal 3-key JSON and rich Creative Director JSON while stripping reasoning', () => {
  assert.deepEqual(
    parseMix(
      '<think>analyzing pace</think>\n```json\n{"genre":"House","energy":"Steady","bass":"Light"}\n```',
    ),
    { genre: 2, energy: 1, bass: 2 },
  )

  assert.deepEqual(
    parseMix(
      JSON.stringify({
        genre: 'Synthwave',
        energy: 'Race day',
        bass: 'Balanced',
        mood: 'Euphoric',
        key: 'D minor',
        note: 'Bright analog arps for progressive surges.',
      }),
    ),
    {
      genre: 3,
      energy: 0,
      bass: 1,
      mood: 1,
      key: 2,
      note: 'Bright analog arps for progressive surges.',
    },
  )

  assert.throws(() => parseMix('{"genre":"invalid","energy":"Steady","bass":"Light"}'))
  assert.throws(() =>
    parseMix('{"genre":"House","energy":"Steady","bass":"Light","mood":"Nonexistent"}'),
  )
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

test('AI prompt includes sanitized optional vibe direction without breaking run JSON or Strava isolation', () => {
  const plan = arrange([sampleLap], [true], settings)
  const promptWithVibe = buildMixPrompt(plan, '  rainy   midnight\ntempo  ')
  assert.match(promptWithVibe, /Direction: "rainy midnight tempo"\./)
  assert.deepEqual(JSON.parse(promptWithVibe.split(' Run: ')[1]), {
    sections: 1,
    minutes: 5,
    secondsPerKm: 300,
  })

  const stravaPromptWithVibe = buildMixPrompt(null, 'bright marathon finish')
  assert.match(stravaPromptWithVibe, /Direction: "bright marathon finish"\./)
  assert.doesNotMatch(stravaPromptWithVibe, /Run:/)
})
