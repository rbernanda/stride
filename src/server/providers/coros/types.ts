export interface CorosAuthMetadata {
  registration_endpoint: string
  authorization_endpoint: string
  token_endpoint: string
}

export interface CorosClientConfig {
  auth: CorosAuthMetadata
  id: string
  resource: string
}

export interface CorosRecord {
  start: number
  end: number
  labelId: string
  sportType: number
  date: string
  name: string
  summary: string
}

export interface CorosSessionState {
  n: number
  token?: string
  sid?: string | null
  protocol?: string | null
  config?: CorosClientConfig
  state?: string
  started?: number
  verifier?: string
  list?: Map<string, CorosRecord>
}
