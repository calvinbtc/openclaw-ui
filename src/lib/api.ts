/**
 * 浏览器侧 HTTP 客户端：所有请求发往同源 `/api`（开发时由 Vite 代理到 SERVER_PORT）。
 *
 * - 与 server/routes.ts 路径一一对应；新增 REST 接口时在此增加方法并更新调用页
 * - 部分页面另配合 useGatewayStore + WebSocket 做实时数据，不仅依赖本文件
 */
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

/** 与 server/routes.ts 路径对齐；rpc() 可透传任意网关方法名供少数未封装的调用 */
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
  /** 本面板 Node 实际连接的 Gateway（与设置页可编辑项一致） */
  panelGatewayGet: () =>
    get<{ ok: boolean; data: { wsUrl: string; displayUrl: string; source: 'panel' | 'env' | 'default' } }>(
      '/settings/panel-gateway',
    ),
  panelGatewaySet: (url: string) => post('/settings/panel-gateway', { url }),
  panelGatewayClear: () => del('/settings/panel-gateway'),
}
