import { z } from 'zod'
import type { ArrangementPlan } from '../../shared/arrangement.js'
import {
  AI_MIX_KEYS,
  AI_MIX_OPTIONAL_KEYS,
  AI_MIX_REQUIRED_KEYS,
  MUSIC_OPTIONS,
  type AiMixSettings,
} from '../../shared/music.js'

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost'])
const LOCAL_TIMEOUT_MS = 100_000
const REMOTE_TIMEOUT_MS = 30_000
const MAX_NOTE_LENGTH = 140

const chatCompletionResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string(),
        }),
      }),
    )
    .min(1),
})

const MAX_VIBE_LENGTH = 120

export function sanitizeVibe(vibe?: string): string {
  if (!vibe) return ''
  return vibe.replace(/\s+/g, ' ').trim().slice(0, MAX_VIBE_LENGTH)
}

export function buildMixPrompt(plan: ArrangementPlan | null, vibe?: string): string {
  const choices = Object.fromEntries(AI_MIX_KEYS.map((key) => [key, MUSIC_OPTIONS[key].choices]))
  const cleanVibe = sanitizeVibe(vibe)
  const directionHint = cleanVibe ? `Direction: ${JSON.stringify(cleanVibe)}. ` : ''
  const formatHint =
    'Return only a JSON object with one exact string for genre, energy, bass, mood and key, plus an optional short note (under 120 characters). Choices: '

  if (!plan) {
    return (
      'Choose an upbeat mix for a running soundtrack. ' +
      directionHint +
      formatHint +
      JSON.stringify(choices)
    )
  }

  const totalSeconds = plan.sum
  const totalKm = plan.parts.reduce((acc, part) => acc + part.km, 0)
  const summary = {
    sections: plan.parts.length,
    minutes: Math.round(totalSeconds / 60),
    secondsPerKm: totalKm ? Math.round(totalSeconds / totalKm) : null,
  }

  return (
    'Choose musical settings to suit this run. ' +
    directionHint +
    formatHint +
    JSON.stringify(choices) +
    ' Run: ' +
    JSON.stringify(summary)
  )
}

export function parseMix(rawContent: string): AiMixSettings {
  const cleaned = rawContent
    .replace(/^[\s\S]*?<\/think>/i, '')
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, '')

  const parsed = z.record(z.string(), z.unknown()).parse(JSON.parse(cleaned))
  const settings: AiMixSettings = { genre: 0, energy: 0, bass: 0 }

  for (const key of AI_MIX_REQUIRED_KEYS) {
    const raw = parsed[key]
    if (typeof raw !== 'string') throw new Error('Invalid AI choice')
    const index = (MUSIC_OPTIONS[key].choices as readonly string[]).indexOf(raw)
    if (index < 0) throw new Error('Invalid AI choice')
    settings[key] = index
  }

  for (const key of AI_MIX_OPTIONAL_KEYS) {
    const raw = parsed[key]
    if (raw === undefined || raw === null) continue
    if (typeof raw !== 'string') throw new Error('Invalid AI choice')
    const index = (MUSIC_OPTIONS[key].choices as readonly string[]).indexOf(raw)
    if (index < 0) throw new Error('Invalid AI choice')
    settings[key] = index
  }

  if (typeof parsed.note === 'string') {
    const trimmed = parsed.note.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH)
    if (trimmed) settings.note = trimmed
  }

  return settings
}

export function resolveAiEndpoint(baseUrl: string, model: string): { url: URL; isLocal: boolean } {
  const url = new URL(baseUrl)
  const isLocal = LOCAL_HOSTS.has(url.hostname)

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new Error('Use HTTPS or a local model server.')
  }
  if (url.username || url.password || url.search || url.hash || !model.trim()) {
    throw new Error('Check your model name and base URL.')
  }

  url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions'
  return { url, isLocal }
}

export async function suggestMix(
  baseUrl: string,
  apiKey: string,
  model: string,
  plan: ArrangementPlan | null,
  signal: AbortSignal,
  vibe?: string,
): Promise<AiMixSettings> {
  const { url, isLocal } = resolveAiEndpoint(baseUrl, model)
  const timeoutMs = isLocal ? LOCAL_TIMEOUT_MS : REMOTE_TIMEOUT_MS

  const promptContent =
    buildMixPrompt(plan, vibe) +
    (isLocal
      ? '\nOutput the chosen mix using this exact JSON shape with your choices: {"genre":"House","energy":"Steady","bass":"Light","mood":"Euphoric","key":"A minor","note":"Crisp four-on-the-floor groove for steady pacing."}.'
      : '')

  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: model.trim(),
      ...(isLocal ? { temperature: 0, response_format: { type: 'json_object' } } : {}),
      messages: [{ role: 'user', content: promptContent }],
    }),
  })

  if (!response.ok) {
    throw new Error(`AI request failed (${response.status}). Check the endpoint, model and access.`)
  }

  try {
    const payload = chatCompletionResponseSchema.parse(await response.json())
    return parseMix(payload.choices[0].message.content)
  } catch {
    throw new Error('The model returned invalid settings. Try another model or retry.')
  }
}
