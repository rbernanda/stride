import { z } from 'zod'
import { options } from './model.js'
import type { Plan } from './render.js'

const keys = ['genre', 'energy', 'bass'] as const
export function prompt(plan: Plan | null) {
  const choices = Object.fromEntries(keys.map((key) => [key, options[key].slice(1)]))
  if (!plan)
    return (
      'Choose an upbeat mix for a running soundtrack. Return only a JSON object with one exact string for each key. Choices: ' +
      JSON.stringify(choices)
    )
  const seconds = plan.sum
  const km = plan.parts.reduce((n, p) => n + p.km, 0)
  const summary = {
    sections: plan.parts.length,
    minutes: Math.round(seconds / 60),
    secondsPerKm: km ? Math.round(seconds / km) : null,
  }
  return (
    'Choose musical settings to suit this run. Return only a JSON object with one exact string for each key. Choices: ' +
    JSON.stringify(choices) +
    ' Run: ' +
    JSON.stringify(summary)
  )
}
export function parseMix(text: string) {
  const mix = z.record(z.string(), z.string()).parse(
    JSON.parse(
      text
        .replace(/^[\s\S]*?<\/think>/i, '')
        .trim()
        .replace(/^```(?:json)?\s*|\s*```$/g, ''),
    ),
  )
  const settings = { genre: 0, energy: 0, bass: 0 }
  for (const key of keys) {
    const index = options[key].indexOf(mix[key]) - 1
    if (index < 0) throw Error('Invalid AI choice')
    settings[key] = index
  }
  return settings
}
export async function suggest(
  base: string,
  key: string,
  model: string,
  plan: Plan | null,
  signal: AbortSignal,
) {
  const url = new URL(base)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))
  )
    throw Error('Use HTTPS or a local model server.')
  if (url.username || url.password || url.search || url.hash || !model.trim())
    throw Error('Check your model name and base URL.')
  url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions'
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(local ? 100000 : 30000)]),
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
    },
    body: JSON.stringify({
      model: model.trim(),
      ...(local ? { temperature: 0, response_format: { type: 'json_object' } } : {}),
      messages: [
        {
          role: 'user',
          content:
            prompt(plan) +
            (local
              ? '\nOutput the chosen mix using this exact JSON shape with your choices: {"genre":"House","energy":"Steady","bass":"Light"}. Use only genre, energy and bass.'
              : ''),
        },
      ],
    }),
  })
  if (!response.ok)
    throw Error(
      'AI request failed (' + response.status + '). Check the endpoint, model and access.',
    )
  try {
    const result = z
      .object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) })
      .parse(await response.json())
    return parseMix(result.choices[0].message.content)
  } catch {
    throw Error('The model returned invalid settings. Try another model or retry.')
  }
}
