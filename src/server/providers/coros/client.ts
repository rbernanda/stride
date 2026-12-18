import { createHash } from 'node:crypto'
import { z } from 'zod'
import { UnauthorizedError } from '../../errors.js'
import type { CorosClientConfig, CorosSessionState } from './types.js'

const COROS_RESOURCE_DISCOVERY_URL =
  'https://mcp.coros.com/.well-known/oauth-protected-resource/mcp'
const COROS_TIMEOUT_MS = 25_000
const MCP_PROTOCOL_VERSION = '2025-06-18'

const authServerMetadataSchema = z.object({
  registration_endpoint: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
})

const protectedResourceSchema = z.object({
  authorization_servers: z.array(z.string()).min(1),
  resource: z.string(),
})

const mcpResultSchema = z.object({
  protocolVersion: z.string().optional(),
  isError: z.boolean().optional(),
  content: z.array(z.object({ text: z.string().optional() })).optional(),
  structuredContent: z.unknown().optional(),
})

export function assertTrustedCorosUrl(url: string): string {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.coros.com')) {
    throw new Error('Unexpected provider')
  }
  return parsed.href
}

export async function corosFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const response = await fetch(assertTrustedCorosUrl(url), {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(COROS_TIMEOUT_MS),
  })

  if (response.status === 401) {
    throw new UnauthorizedError('Reconnect COROS to load runs.')
  }
  if (!response.ok) {
    throw new Error(
      `COROS returned ${response.status} for ${new URL(url).pathname}. Please reconnect or try again later.`,
    )
  }
  return response
}

export async function registerCorosClient(redirectUri: string): Promise<CorosClientConfig> {
  const resourceMeta = protectedResourceSchema.parse(
    await (await corosFetch(COROS_RESOURCE_DISCOVERY_URL)).json(),
  )
  const issuer = assertTrustedCorosUrl(resourceMeta.authorization_servers[0])
  const auth = authServerMetadataSchema.parse(
    await (
      await corosFetch(new URL('/.well-known/oauth-authorization-server', issuer).href)
    ).json(),
  )

  const registration = (await (
    await corosFetch(auth.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Stride Run Studio',
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
      }),
    })
  ).json()) as { client_id?: unknown }

  return {
    auth,
    id: z.string().min(1).parse(registration.client_id),
    resource: assertTrustedCorosUrl(resourceMeta.resource),
  }
}

export function buildCorosAuthorizeUrl(
  config: CorosClientConfig,
  redirectUri: string,
  state: string,
  verifier: string,
): string {
  const query = new URLSearchParams({
    client_id: config.id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'mcp.tools',
    state,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    resource: config.resource,
  })
  return `${assertTrustedCorosUrl(config.auth.authorization_endpoint)}?${query}`
}

export async function exchangeCorosCode(
  config: CorosClientConfig,
  redirectUri: string,
  code: string,
  verifier: string,
): Promise<string> {
  const payload = (await (
    await corosFetch(config.auth.token_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: config.id,
        redirect_uri: redirectUri,
        code,
        code_verifier: verifier,
        resource: config.resource,
      }),
    })
  ).json()) as { access_token?: unknown }

  if (!payload.access_token) throw new Error('Missing access token')
  return z.string().min(1).parse(payload.access_token)
}

async function readEventStreamMessage(
  body: NonNullable<Response['body']>,
  expectedId: number,
): Promise<Record<string, unknown> | undefined> {
  let buffer = ''
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload) continue
      const parsed = JSON.parse(payload) as Record<string, unknown>
      if (parsed.id === expectedId) return parsed
    }
  }
  return undefined
}

async function callMcpRpc(session: CorosSessionState, method: string, params: unknown) {
  if (!session.config || !session.token) throw new UnauthorizedError()

  const headers: Record<string, string> = {
    authorization: `Bearer ${session.token}`,
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
  }
  if (session.sid) headers['mcp-session-id'] = session.sid
  if (session.protocol) headers['mcp-protocol-version'] = session.protocol

  const requestId = method.startsWith('notifications/') ? undefined : ++session.n
  const response = await corosFetch(session.config.resource, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }),
  })

  if (response.headers.has('mcp-session-id')) {
    session.sid = response.headers.get('mcp-session-id')
  }
  if (!requestId) return mcpResultSchema.parse({})

  let rpcEnvelope: { id?: unknown; result?: { isError?: boolean } } | undefined
  if (response.headers.get('content-type')?.includes('event-stream')) {
    if (!response.body) throw new Error('Missing COROS stream')
    rpcEnvelope = await readEventStreamMessage(response.body, requestId)
  } else {
    rpcEnvelope = (await response.json()) as { id?: unknown; result?: { isError?: boolean } }
  }

  if (rpcEnvelope?.id !== requestId || !rpcEnvelope?.result || rpcEnvelope.result.isError) {
    throw new Error('COROS could not read that activity. Try another date range or reconnect.')
  }

  return mcpResultSchema.parse(rpcEnvelope.result)
}

export async function callCorosTool(
  session: CorosSessionState,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!session.protocol) {
    const init = await callMcpRpc(session, 'initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'Stride', version: '1.0' },
    })
    if (!init.protocolVersion) throw new Error('COROS initialization failed')
    session.protocol = init.protocolVersion
    await callMcpRpc(session, 'notifications/initialized', {})
  }

  const result = await callMcpRpc(session, 'tools/call', { name, arguments: args })
  const value: unknown = result.content?.[0]?.text ?? result.structuredContent
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return value
    }
  }
  return value
}
