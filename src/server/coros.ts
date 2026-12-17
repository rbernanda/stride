import { z } from 'zod'
import { validate } from '../client/arrangement.js'
export class Unauthorized extends Error {}
const authSchema = z.object({
  registration_endpoint: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
})
export type Config = Awaited<ReturnType<typeof setup>>
export interface Session {
  at: number
  n: number
  token?: string
  sid?: string | null
  protocol?: string | null
  config?: Config
  state?: string
  started?: number
  verifier?: string
  list?: Map<string, ReturnType<typeof records>[number]>
}
const resultSchema = z.object({
  protocolVersion: z.string().optional(),
  isError: z.boolean().optional(),
  content: z.array(z.object({ text: z.string().optional() })).optional(),
  structuredContent: z.unknown().optional(),
})
export const trust = (url: string) => {
  const u = new URL(url)
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.coros.com'))
    throw Error('Unexpected provider')
  return u.href
}
export async function provider(url: string, opts: RequestInit = {}) {
  const response = await fetch(trust(url), {
    ...opts,
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  })
  if (response.status === 401) throw new Unauthorized('Reconnect COROS to load runs.')
  if (!response.ok)
    throw Error(
      'COROS returned ' +
        response.status +
        ' for ' +
        new URL(url).pathname +
        '. Please reconnect or try again later.',
    )
  return response
}
export async function setup(redirect_uri: string) {
  const meta = z
    .object({ authorization_servers: z.array(z.string()).min(1), resource: z.string() })
    .parse(
      await (
        await provider('https://mcp.coros.com/.well-known/oauth-protected-resource/mcp')
      ).json(),
    )
  const issuer = trust(meta.authorization_servers[0])
  const auth = authSchema.parse(
    await (await provider(new URL('/.well-known/oauth-authorization-server', issuer).href)).json(),
  )
  const client = await (
    await provider(auth.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Stride Run Studio',
        redirect_uris: [redirect_uri],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
      }),
    })
  ).json()
  return { auth, id: z.string().min(1).parse(client.client_id), resource: trust(meta.resource) }
}
async function rpc(s: Session, method: string, params: unknown) {
  if (!s.config || !s.token) throw new Unauthorized()
  const headers: Record<string, string> = {
    authorization: 'Bearer ' + s.token,
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
  }
  if (s.sid) headers['mcp-session-id'] = s.sid
  if (s.protocol) headers['mcp-protocol-version'] = s.protocol
  const id = method.startsWith('notifications/') ? undefined : ++s.n
  const r = await provider(s.config.resource, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
  if (r.headers.has('mcp-session-id')) s.sid = r.headers.get('mcp-session-id')
  if (!id) return resultSchema.parse({})
  let obj
  if (r.headers.get('content-type')?.includes('event-stream')) {
    if (!r.body) throw Error('Missing COROS stream')
    let buf = ''
    outer: for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      buf += chunk
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() ?? ''
      for (const line of lines)
        if (line.startsWith('data:')) {
          const x = JSON.parse(line.slice(5))
          if (x.id === id) {
            obj = x
            break outer
          }
        }
    }
  } else obj = await r.json()
  if (obj?.id !== id || !obj?.result || obj.result.isError)
    throw Error('COROS could not read that activity. Try another date range or reconnect.')
  return resultSchema.parse(obj.result)
}
export async function tool(s: Session, name: string, args: Record<string, unknown>) {
  if (!s.protocol) {
    const init = await rpc(s, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Stride', version: '1.0' },
    })
    if (!init.protocolVersion) throw Error('COROS initialization failed')
    s.protocol = init.protocolVersion
    await rpc(s, 'notifications/initialized', {})
  }
  const result = await rpc(s, 'tools/call', { name, arguments: args })
  let v = result.content?.[0]?.text ?? result.structuredContent
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {}
  }
  return v
}
export function records(txt: unknown) {
  if (typeof txt !== 'string') throw Error('Unknown COROS activity format')
  const list = []
  for (const row of txt.split(/\n(?=\s*\d+\.\s)/)) {
    const pair = row.match(/LabelId:\s*(\d+)\s*\|\s*SportType:\s*(\d+)/i)
    if (!pair) continue
    const start = Number(row.match(/startTimestamp\s*[=:]\s*(\d+)/)?.[1]),
      end = Number(row.match(/endTimestamp\s*[=:]\s*(\d+)/)?.[1])
    list.push({
      start,
      end,
      labelId: pair[1],
      sportType: +pair[2],
      date: row.match(/\d{4}-\d\d-\d\d/)?.[0] ?? 'Unknown date',
      name: row.match(/Location:[ \t]*([^\n]+)/)?.[1]?.trim() || 'Run',
      summary: row.match(/Distance:\s*([^|\n]+)/)?.[1]?.trim() || '',
    })
  }
  if (!list.length && !/\b0 records|no (?:sport|workout|activity|record|data)/i.test(txt))
    throw Error('Unrecognized activity list. Try importing a file.')
  return list
}

const row = z.object({
  distance: z.number().nullish(),
  time: z.number(),
  avgHr: z.number().nullish(),
  avgCadence: z.number().nullish(),
  avgPower: z.number().nullish(),
  mode: z.number().nullish(),
})
function normalize(rows: z.infer<typeof row>[], custom: boolean) {
  return validate(
    rows
      .filter((l) => l.time > 0)
      .map((l) => [
        (l.distance ?? 0) / (custom ? 1000 : 100000),
        l.time,
        l.avgHr ?? null,
        l.avgCadence ?? null,
        l.avgPower ?? null,
        custom ? 0 : (l.mode ?? 0),
      ]),
  )
}
export function windowLaps(data: unknown) {
  return normalize(z.object({ laps: z.array(row) }).parse(data).laps, true)
}
export function laps(data: unknown) {
  const groups = z
    .object({ lapGroups: z.array(z.object({ type: z.number(), laps: z.array(row).nullish() })) })
    .parse(data).lapGroups
  const available = groups.filter((g) => g.type !== -1 && g.laps?.length)
  const group =
    available.find((g) => g.type === 2) ??
    available.sort((a, b) => (b.laps?.length ?? 0) - (a.laps?.length ?? 0))[0]
  if (!group?.laps) throw Error('No recorded laps found.')
  return normalize(group.laps, false)
}
