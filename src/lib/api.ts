import type {
  AgentFilePayload,
  AgentPersonaSourcePayload,
} from '@/lib/agent-file-types'
import type {
  UsageCostPayload,
  UsageLogsPayload,
  UsagePayload,
  UsageTimeseriesPayload,
} from '@/lib/usage-types'
import type { SessionInterventionRecord } from '@/lib/interventions'

/**
 * 浏览器侧 HTTP 客户端：所有请求发往同源 `/api`（开发时由 Vite 代理到 SERVER_PORT）。
 *
 * - 与 server/routes.ts 路径一一对应；新增 REST 接口时在此增加方法并更新调用页
 * - 部分页面另配合 useGatewayStore + WebSocket 做实时数据，不仅依赖本文件
 */
const BASE = '/api'

/** 与 server `GET /audit/ledger` 返回的 entries 项对齐（schema v1） */
export interface PanelAuditLedgerEntry {
  schemaVersion: 1
  ts: number
  source: 'panel-node'
  scope: string
  level: string
  title: string
  detail: string
  code?: string
  extra?: Record<string, unknown>
}

async function get<T = any>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`)
  const json = await res.json()
  if (!json.ok && res.status >= 400) throw new Error(json.error || 'API error')
  return json
}

async function getData<T>(path: string): Promise<T> {
  const json = await get<{ ok: boolean; data: T }>(path)
  return json.data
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
  auditLedger: (params?: { limit?: number; scope?: string; level?: 'info' | 'warning' | 'danger' }) => {
    const qs = new URLSearchParams()
    if (params?.limit != null) qs.set('limit', String(params.limit))
    if (params?.scope?.trim()) qs.set('scope', params.scope.trim())
    if (params?.level) qs.set('level', params.level)
    const q = qs.toString()
    return get<{
      ok: boolean
      data: { entries: PanelAuditLedgerEntry[]; ledgerPath: string }
    }>(`/audit/ledger${q ? `?${q}` : ''}`)
  },
  interventionsGet: () =>
    getData<{
      records: Record<string, SessionInterventionRecord>
      updatedAt: number
      persistencePath: string
    }>('/interventions'),
  interventionUpsert: async (record: SessionInterventionRecord) => {
    const j = await put<{
      ok: boolean
      data?: { record: SessionInterventionRecord; updatedAt: number }
      error?: string
    }>('/interventions', record)
    if (!j.ok || !j.data?.record) throw new Error(j.error || '保存人工介入失败')
    return j.data
  },
  interventionDelete: async (sessionKey: string) => {
    const j = await del<{ ok: boolean; error?: string }>(
      `/interventions?sessionKey=${encodeURIComponent(sessionKey)}`,
    )
    if (!j.ok) throw new Error(j.error || '删除人工介入失败')
  },
  systemResources: () => get('/system/resources'),
  systemActions: () => get('/system/actions'),
  systemActionRun: (action: string, body?: any) => post(`/system/actions/${encodeURIComponent(action)}`, body),
  gatewayStatus: () => get('/gateway/status'),
  gatewayCapabilities: () => get('/gateway/capabilities'),
  agents: () => get('/agents'),
  agentIdentity: (id: string) => get(`/agents/${id}/identity`),
  agentFileGet: (id: string, fileName: string) =>
    getData<AgentFilePayload>(`/agents/${encodeURIComponent(id)}/files/${encodeURIComponent(fileName)}`),
  agentFileSet: (id: string, fileName: string, body: { content: string }) =>
    put<{ ok: boolean; data: AgentFilePayload }>(
      `/agents/${encodeURIComponent(id)}/files/${encodeURIComponent(fileName)}`,
      body,
    ).then((res) => res.data),
  agentPersonaSource: (id: string) =>
    getData<AgentPersonaSourcePayload>(`/agents/${encodeURIComponent(id)}/persona-source`),
  agentProfileUpdate: (id: string, body: { name?: string }) =>
    put(`/agents/${encodeURIComponent(id)}/profile`, body),
  agentIdentityNameUpdate: (id: string, body: { name: string }) =>
    put(`/agents/${encodeURIComponent(id)}/identity-name`, body),
  models: () => get('/models'),
  config: () => get('/config'),
  configSchema: () => get('/config/schema'),
  configSet: (raw: string) => put('/config', { raw }),
  sessions: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return get(`/sessions${qs}`)
  },
  sessionDelete: (key: string) => del(`/sessions/${encodeURIComponent(key)}`),
  sessionCreate: (key: string) => post('/rpc', { method: 'sessions.create', params: { key } }),
  sessionReset: (key: string) => post(`/sessions/${encodeURIComponent(key)}/reset`),
  sessionSend: (key: string, message: string) =>
    post(`/sessions/${encodeURIComponent(key)}/send`, { message }),
  chatSend: (sessionKey: string, message: string, idempotencyKey: string) =>
    post('/rpc', { method: 'chat.send', params: { sessionKey, message, idempotencyKey } }),
  sessionPatch: (key: string, updates: Record<string, any>) =>
    patch(`/sessions/${encodeURIComponent(key)}`, updates),
  usage: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return getData<UsagePayload>(`/usage${qs}`)
  },
  usageCost: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return getData<UsageCostPayload>(`/usage/cost${qs}`)
  },
  usageLogs: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return getData<UsageLogsPayload>(`/usage/logs${qs}`)
  },
  usageTimeseries: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return getData<UsageTimeseriesPayload>(`/usage/timeseries${qs}`)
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
  nodeDiagnostics: () => get('/nodes/diagnostics'),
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
  panelPolicyGet: () =>
    get<{ ok: boolean; data: { readOnly: boolean; allowMutations: boolean } }>(
      '/settings/panel-policy',
    ),
  panelPolicySet: (body: { readOnly: boolean; allowMutations: boolean }) =>
    put('/settings/panel-policy', body),
}
