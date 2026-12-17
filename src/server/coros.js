export const trust = (url) => {
  const u = new URL(url)
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.coros.com'))
    throw Error('Unexpected provider')
  return u.href
}
export async function provider(url, opts = {}) {
  const response = await fetch(trust(url), {
    ...opts,
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  })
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
export async function setup(redirect_uri) {
  const meta = await fetch('https://mcp.coros.com/.well-known/oauth-protected-resource/mcp', {
    signal: AbortSignal.timeout(12000),
  }).then((r) => r.json())
  const issuer = trust(meta.authorization_servers[0])
  const auth = await (await provider(issuer + '.well-known/oauth-authorization-server')).json()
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
  return { auth, id: client.client_id, resource: trust(meta.resource) }
}
async function rpc(s, method, params) {
  const headers = {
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
  if (!id) return
  let obj
  if (r.headers.get('content-type')?.includes('event-stream')) {
    let buf = ''
    outer: for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      buf += chunk
      const lines = buf.split(/\r?\n/)
      buf = lines.pop()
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
  if (!obj?.result || obj.result.isError)
    throw Error('COROS could not read that activity. Try another date range or reconnect.')
  return obj.result
}
export async function tool(s, name, args) {
  if (!s.protocol) {
    const init = await rpc(s, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Stride', version: '1.0' },
    })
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
export function records(txt) {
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
      date: row.match(/\d{4}-\d\d-\d\d/)?.[0],
      name: row.match(/Location:[ \t]*([^\n]+)/)?.[1]?.trim() || 'Run',
      summary: row.match(/Distance:\s*([^|\n]+)/)?.[1]?.trim() || '',
    })
  }
  if (!list.length && !/0 records|no (?:sport|workout|activity|record|data)/i.test(txt))
    throw Error('Unrecognized activity list. Try importing a file.')
  return list
}
export function laps(data) {
  const group =
    data.lapGroups?.find((g) => g.type === 2 && g.laps?.length) ||
    data.lapGroups?.filter((g) => g.laps?.length).sort((a, b) => b.laps.length - a.laps.length)[0]
  if (!group) throw Error('No recorded laps found.')
  return group.laps
    .map((l) => [l.distance / 100000 || 0, l.time, l.avgHr, l.avgCadence, l.avgPower, l.mode ?? 0])
    .filter((l) => l[1] > 0)
}
