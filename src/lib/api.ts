const BASE = '/api'

async function get<T = any>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`)
  const json = await res.json()
  if (!json.ok && res.status >= 400) throw new Error(json.error || 'API error')
  return json
}

async function post<T = any>(path: string, body?: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json()
}

async function patch<T = any>(path: string, body?: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json()
}

async function del<T = any>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'DELETE' })
  return res.json()
}

async function put<T = any>(path: string, body?: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json()
}

export const api = {
  health: () => get<{ ok: boolean; connected: boolean; hasScopes: boolean; pairingStatus: string }>('/health'),
  systemResources: () => get('/system/resources'),
  gatewayStatus: () => get('/gateway/status'),
  agents: () => get('/agents'),
  agentIdentity: (id: string) => get(`/agents/${id}/identity`),
  models: () => get('/models'),
  config: () => get('/config'),
  configSchema: () => get('/config/schema'),
  configSet: (raw: string) => put('/config', { raw }),
  sessions: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return get(`/sessions${qs}`)
  },
  sessionDelete: (key: string) => del(`/sessions/${encodeURIComponent(key)}`),
  sessionReset: (key: string) => post(`/sessions/${encodeURIComponent(key)}/reset`),
  sessionPatch: (key: string, updates: Record<string, any>) =>
    patch(`/sessions/${encodeURIComponent(key)}`, updates),
  usage: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return get(`/usage${qs}`)
  },
  usageCost: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return get(`/usage/cost${qs}`)
  },
  usageTimeseries: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return get(`/usage/timeseries${qs}`)
  },
  channelsStatus: () => get('/channels/status'),
  skillsStatus: () => get('/skills/status'),
  skillsInstall: (body: any) => post('/skills/install', body),
  skillsUpdate: (body: any) => post('/skills/update', body),
  toolsCatalog: () => get('/tools/catalog'),
  logsTail: (limit = 100) => get(`/logs/tail?limit=${limit}`),
  cronList: () => get('/cron'),
  cronStatus: () => get('/cron/status'),
  cronRun: (id: string) => post(`/cron/${encodeURIComponent(id)}/run`),
  cronUpdate: (id: string, patch: Record<string, any>) =>
    put(`/cron/${encodeURIComponent(id)}`, patch),
  cronDelete: (id: string) => del(`/cron/${encodeURIComponent(id)}`),
  cronAdd: (body: any) => post('/cron', body),
  nodes: () => get('/nodes'),
  snapshot: () => get('/snapshot'),
  rpc: (method: string, params?: any) => post('/rpc', { method, params }),
  updateRun: () => post('/update/run'),
}
