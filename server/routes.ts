/**
 * HTTP API 路由：把浏览器请求转为 Gateway JSON-RPC。
 *
 * 约定：
 * - 多数接口返回 `{ ok: true, data }`；RPC 失败时为 `{ ok: false, error }` 且 HTTP 502
 * - `gateway.hasScopes === true`：可调用完整 operator 方法（如 channels.status 带 probe）
 * - 未授权/仅 snapshot 时：部分 GET 从 gateway.snapshot / healthCache 拼装只读数据，并带 `source: 'snapshot'`
 *
 * 新增网关能力时：优先在此增加路由，前端通过 src/lib/api.ts 封装调用。
 */
import { Router, type Request, type Response } from 'express'
import type { GatewayClient } from './gateway-client'
import { attachGatewayTarget, extractNodeCount, getSystemResources } from './system-monitor'
import { wsUrlToHttpDisplay, normalizeGatewayWsUrl } from './gateway-url'
import { writePanelGatewayUrl, clearPanelGatewayFile, panelGatewaySource } from './panel-settings'
import { readPanelOperationPolicy, writePanelOperationPolicy } from './panel-policy'
import {
  normalizeUsageCostPayload,
  normalizeUsagePayload,
  normalizeUsageTimeseriesPayload,
} from './usage-normalizers'
import { buildUsageLedgerPayload } from './usage-ledger'
import type { PanelAuditScope } from './panel-audit'
import { logPanelAudit } from './panel-audit'
import { appendPanelAuditLedgerRow, readAuditLedger, sanitizeAuditExtra, getAuditLedgerPath } from './panel-audit-ledger'
import {
  deleteInterventionRecord,
  getInterventionsPersistencePath,
  readInterventionsFile,
  upsertInterventionFromBody,
} from './interventions-persistence'
import { collectUsageAuditSignals } from './usage-audit-signals'

export interface CreateRouterOptions {
  /** 清除面板覆盖文件后，用于回退的 Gateway URL（env 或默认） */
  resolveInitialGatewayUrl: () => string
  /** 向浏览器广播面板本地触发的实时事件 */
  emitRealtimeEvent?: (event: {
    event: string
    source: 'panel'
    payload?: Record<string, unknown>
  }) => void
}

type ControlActionKey = 'restart' | 'stop' | 'start' | 'doctor' | 'upgrade'

interface ControlActionDescriptor {
  key: ControlActionKey
  label: string
  description: string
  methods: string[]
}

interface AgentFileListRow {
  name: string
  path?: string | null
  missing?: boolean
  size?: number | null
  updatedAtMs?: number | null
}

const CONTROL_ACTIONS: ControlActionDescriptor[] = [
  {
    key: 'restart',
    label: '重启 Gateway',
    description: '请求目标 Gateway 执行安全重启。',
    methods: ['gateway.restart', 'system.gateway.restart'],
  },
  {
    key: 'stop',
    label: '停止 Gateway',
    description: '请求目标 Gateway 执行安全停止。',
    methods: ['gateway.stop', 'system.gateway.stop'],
  },
  {
    key: 'start',
    label: '启动 Gateway',
    description: '请求目标环境启动 Gateway 进程。',
    methods: ['gateway.start', 'system.gateway.start'],
  },
  {
    key: 'doctor',
    label: '故障诊断',
    description: '执行一次环境/连接健康诊断。',
    methods: ['doctor.run', 'system.doctor', 'doctor'],
  },
  {
    key: 'upgrade',
    label: '执行升级',
    description: '触发当前实例的升级流程。',
    methods: ['update.run'],
  },
]

export function createRouter(gateway: GatewayClient, opts: CreateRouterOptions): Router {
  const router = Router()

  function getPanelPolicy() {
    return readPanelOperationPolicy()
  }

  function denyMutationWhenBlocked(res: Response, actionLabel: string): boolean {
    const policy = getPanelPolicy()
    if (policy.readOnly) {
      res.status(403).json({
        ok: false,
        error: `panel is read-only: ${actionLabel}`,
        code: 'PANEL_READ_ONLY',
        policy,
      })
      return true
    }
    if (!policy.allowMutations) {
      res.status(403).json({
        ok: false,
        error: `panel mutations disabled: ${actionLabel}`,
        code: 'PANEL_MUTATIONS_DISABLED',
        policy,
      })
      return true
    }
    return false
  }

  function isMutatingRpcMethod(method: string): boolean {
    const normalized = method.trim().toLowerCase()
    if (!normalized) return false
    if ([
      'chat.send',
      'sessions.create',
      'sessions.patch',
      'sessions.send',
      'sessions.reset',
      'sessions.delete',
      'skills.install',
      'skills.update',
      'cron.add',
      'cron.update',
      'cron.remove',
      'cron.run',
      'update.run',
      'agents.update',
      'agents.files.set',
      'config.set',
      'config.apply',
      'doctor.run',
      'system.doctor',
      'doctor',
      'gateway.restart',
      'gateway.stop',
      'gateway.start',
      'system.gateway.restart',
      'system.gateway.stop',
      'system.gateway.start',
    ].includes(normalized)) {
      return true
    }
    return /\.(set|update|patch|delete|remove|create|run|send|install)$/i.test(normalized)
  }

  /** 执行单条 RPC，捕获异常为 { ok: false }，供 try/catch 边界统一处理 */
  async function tryRpc(method: string, params: any = {}): Promise<{ ok: true; data: any } | { ok: false; error: string }> {
    try {
      const data = await gateway.request(method, params)
      return { ok: true, data }
    } catch (err: any) {
      return { ok: false, error: err.message }
    }
  }

  /** 写回 Express 响应的 RPC 封装（成功 200 JSON / 失败 502 JSON） */
  async function rpc(req: Request, res: Response, method: string, params?: any) {
    const result = await tryRpc(method, params ?? req.body ?? {})
    if (result.ok) {
      res.json(result)
    } else {
      res.status(502).json(result)
    }
  }

  function emitPanelRealtimeEvent(event: string, payload?: Record<string, unknown>) {
    opts.emitRealtimeEvent?.({
      event,
      source: 'panel',
      payload,
    })
  }

  function sanitizeRpcParamsForAudit(method: string, params: unknown): Record<string, unknown> {
    if (!params || typeof params !== 'object' || Array.isArray(params)) return { method }
    const p = params as Record<string, unknown>
    const out: Record<string, unknown> = { method }
    const pick = (k: string) => {
      const v = p[k]
      if (v != null && typeof v !== 'object') out[k] = v
    }
    ;['agentId', 'key', 'sessionKey', 'jobId', 'id', 'name', 'fileName', 'skillId'].forEach(pick)
    if (typeof p.message === 'string') out.messageLength = p.message.length
    if (typeof p.text === 'string') out.textLength = p.text.length
    return out
  }

  function recordRpcMutationAudit(method: string, params: unknown, result: { ok: boolean; error?: string }) {
    const safe = sanitizeRpcParamsForAudit(method, params)
    if (result.ok) {
      emitPanelAudit('rpc', 'info', `RPC ${method}`, '调用成功', 'rpc.mutation.ok', safe)
    } else {
      emitPanelAudit('rpc', 'danger', `RPC ${method}`, result.error || '调用失败', 'rpc.mutation.failed', {
        ...safe,
        error: result.error,
      })
    }
  }

  function emitPanelAudit(
    scope: PanelAuditScope,
    level: 'info' | 'warning' | 'danger',
    title: string,
    detail: string,
    code?: string,
    extra?: Record<string, unknown>,
  ) {
    logPanelAudit(scope, level, title, detail, { code, ...extra })
    const safeExtra = sanitizeAuditExtra(extra)
    appendPanelAuditLedgerRow({
      schemaVersion: 1,
      ts: Date.now(),
      source: 'panel-node',
      scope,
      level,
      title,
      detail,
      code,
      extra: safeExtra,
    })
    emitPanelRealtimeEvent('panel.audit', {
      scope,
      level,
      title,
      detail,
      code: code ?? null,
      ...(safeExtra ?? {}),
    })
  }

  function describeControlActions() {
    return CONTROL_ACTIONS.map((item) => {
      const matchedMethod = item.methods.find((method) => gateway.featureMethods.includes(method)) ?? null
      const connected = gateway.connected
      const available = connected && matchedMethod != null
      let reason = ''
      if (!connected) {
        reason = '当前控制面板未连接到 Gateway，无法发起远程控制动作。'
      } else if (!matchedMethod) {
        reason = '当前 Gateway 未暴露对应控制方法。'
      } else {
        reason = `当前将调用 ${matchedMethod}`
      }
      return {
        key: item.key,
        label: item.label,
        description: item.description,
        available,
        matchedMethod,
        methods: item.methods,
        reason,
      }
    })
  }

  function upsertIdentityName(content: string, name: string): string {
    const normalizedName = name.trim()
    if (!normalizedName) return content
    const nameLine = `- **Name:** ${normalizedName}`
    if (!content.trim()) {
      return `# IDENTITY.md - Who Am I?\n\n${nameLine}\n`
    }
    if (/\-\s+\*\*Name:\*\*.*$/m.test(content)) {
      return content.replace(/\-\s+\*\*Name:\*\*.*$/m, nameLine)
    }
    if (/^# .+$/m.test(content)) {
      return content.replace(/^# .+$/m, (line) => `${line}\n\n${nameLine}`)
    }
    return `${nameLine}\n\n${content}`
  }

  async function writeAgentIdentityName(agentId: string, name: string) {
    const current = await tryRpc('agents.files.get', { agentId, name: 'IDENTITY.md' })
    if (!current.ok) throw new Error(current.error)
    const payload = (current.data ?? {}) as {
      file?: { content?: unknown; missing?: unknown }
    }
    const oldContent =
      payload.file && typeof payload.file.content === 'string'
        ? payload.file.content
        : ''
    const nextContent = upsertIdentityName(oldContent, name)
    const saved = await tryRpc('agents.files.set', {
      agentId,
      name: 'IDENTITY.md',
      content: nextContent,
    })
    if (!saved.ok) throw new Error(saved.error)
    return {
      name: 'IDENTITY.md',
      content: nextContent,
      source: 'gateway-identity-file' as const,
    }
  }

  function asObject(value: unknown): Record<string, unknown> | null {
    return value != null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  }

  function asString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null
  }

  function asBoolean(value: unknown): boolean | null {
    return typeof value === 'boolean' ? value : null
  }

  function listAgentFileCapabilities() {
    return {
      list: gateway.featureMethods.includes('agents.files.list'),
      get: gateway.featureMethods.includes('agents.files.get'),
      set: gateway.featureMethods.includes('agents.files.set'),
      identity: gateway.featureMethods.includes('agent.identity.get'),
    }
  }

  function normalizeAgentFileList(result: unknown): AgentFileListRow[] {
    const root = asObject(result)
    const files = Array.isArray(root?.files) ? root?.files : []
    return files
      .map((item) => asObject(item))
      .filter((item): item is Record<string, unknown> => item != null)
      .map((item) => ({
        name: asString(item.name) ?? 'unknown',
        path: asString(item.path),
        missing: asBoolean(item.missing) ?? false,
        size: item.size == null ? null : Number(item.size),
        updatedAtMs: item.updatedAtMs == null ? null : Number(item.updatedAtMs),
      }))
  }

  function buildAgentFileReadOnlyReason(canWriteRemote: boolean, policy: ReturnType<typeof getPanelPolicy>) {
    if (policy.readOnly) return '当前面板处于只读模式'
    if (!policy.allowMutations) return '当前面板已禁用变更操作'
    if (!canWriteRemote) return '当前 Gateway 未暴露 agents.files.set，暂不支持远端写入'
    return null
  }

  function extractNodeList(result: unknown): Record<string, unknown>[] {
    if (Array.isArray(result)) {
      return result.filter((item): item is Record<string, unknown> => asObject(item) != null)
    }
    const root = asObject(result)
    const nested =
      (root && Array.isArray(root.nodes) ? root.nodes : null) ??
      (root && asObject(root.data) && Array.isArray(asObject(root.data)!.nodes) ? asObject(root.data)!.nodes : null)
    return Array.isArray(nested)
      ? nested.filter((item): item is Record<string, unknown> => asObject(item) != null)
      : []
  }

  function pickNodeId(node: Record<string, unknown>, describe?: Record<string, unknown> | null): string | null {
    return (
      asString(node.nodeId) ??
      asString(node.id) ??
      asString(node.key) ??
      asString(node.deviceId) ??
      asString(describe?.nodeId) ??
      asString(describe?.id) ??
      null
    )
  }

  function pickNodeLabel(node: Record<string, unknown>, describe?: Record<string, unknown> | null): string {
    return (
      asString(node.label) ??
      asString(node.name) ??
      asString(node.host) ??
      asString(node.ip) ??
      asString(describe?.label) ??
      asString(describe?.name) ??
      asString(describe?.host) ??
      pickNodeId(node, describe) ??
      '未命名 node'
    )
  }

  function pickNodeStatus(node: Record<string, unknown>, describe?: Record<string, unknown> | null): string | null {
    return (
      asString(node.status) ??
      asString(node.state) ??
      asString(node.connectionStatus) ??
      asString(describe?.status) ??
      asString(describe?.state) ??
      null
    )
  }

  function inferNodeOnline(node: Record<string, unknown>, describe?: Record<string, unknown> | null): boolean | null {
    const direct =
      asBoolean(node.online) ??
      asBoolean(node.connected) ??
      asBoolean(describe?.online) ??
      asBoolean(describe?.connected)
    if (direct != null) return direct
    const status = pickNodeStatus(node, describe)?.toLowerCase()
    if (!status) return null
    if (['online', 'connected', 'ready', 'active', 'ok'].includes(status)) return true
    if (['offline', 'disconnected', 'inactive', 'error'].includes(status)) return false
    return null
  }

  async function describeNode(nodeId: string): Promise<Record<string, unknown> | null> {
    if (!gateway.featureMethods.includes('node.describe')) return null
    const result = await tryRpc('node.describe', { nodeId })
    if (!result.ok) return null
    return asObject(result.data) ?? asObject(asObject(result.data)?.data) ?? null
  }

  // ── 健康 / 连接状态 ──
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      connected: gateway.connected,
      hasScopes: gateway.hasScopes,
      pairingStatus: gateway.pairingStatus,
    })
  })

  router.get('/audit/ledger', (req, res) => {
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 200
    const limit = Number.isFinite(limitRaw) ? limitRaw : 200
    const scope = typeof req.query.scope === 'string' && req.query.scope.trim() ? req.query.scope.trim() : undefined
    const levelRaw =
      typeof req.query.level === 'string' ? req.query.level.trim().toLowerCase() : ''
    const level =
      levelRaw === 'info' || levelRaw === 'warning' || levelRaw === 'danger' ? levelRaw : undefined
    const entries = readAuditLedger({ limit, scope, level })
    res.json({
      ok: true,
      data: {
        entries,
        ledgerPath: getAuditLedgerPath(),
      },
    })
  })

  router.get('/interventions', (_req, res) => {
    const file = readInterventionsFile()
    res.json({
      ok: true,
      data: {
        records: file.records,
        updatedAt: file.updatedAt,
        persistencePath: getInterventionsPersistencePath(),
      },
    })
  })

  router.put('/interventions', (req, res) => {
    if (denyMutationWhenBlocked(res, 'upsert intervention record')) return
    try {
      const { record, updatedAt } = upsertInterventionFromBody(req.body)
      emitPanelAudit(
        'intervention',
        'info',
        '人工介入记录已保存',
        `${record.sessionKey} → ${record.status}`,
        'intervention.upsert',
        { sessionKey: record.sessionKey, status: record.status },
      )
      emitPanelRealtimeEvent('intervention.updated', { sessionKey: record.sessionKey, action: 'upsert' })
      res.json({ ok: true, data: { record, updatedAt } })
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || 'invalid body' })
    }
  })

  router.delete('/interventions', (req, res) => {
    if (denyMutationWhenBlocked(res, 'delete intervention record')) return
    const sessionKey =
      typeof req.query.sessionKey === 'string'
        ? req.query.sessionKey.trim()
        : typeof req.body?.sessionKey === 'string'
          ? req.body.sessionKey.trim()
          : ''
    if (!sessionKey) {
      return res.status(400).json({ ok: false, error: 'query sessionKey 必填' })
    }
    const existed = deleteInterventionRecord(sessionKey)
    emitPanelAudit(
      'intervention',
      'info',
      '人工介入记录已清除',
      sessionKey,
      'intervention.delete',
      { sessionKey, existed },
    )
    emitPanelRealtimeEvent('intervention.updated', { sessionKey, action: 'delete' })
    res.json({ ok: true, data: { sessionKey, deleted: existed } })
  })

  router.get('/system/actions', (_req, res) => {
    res.json({
      ok: true,
      data: {
        connected: gateway.connected,
        actions: describeControlActions(),
      },
    })
  })

  router.post('/system/actions/:action', async (req, res) => {
    if (denyMutationWhenBlocked(res, `system action ${req.params.action}`)) return
    const action = req.params.action as ControlActionKey
    const descriptor = CONTROL_ACTIONS.find((item) => item.key === action)
    if (!descriptor) {
      return res.status(404).json({ ok: false, error: 'unknown action' })
    }
    if (!gateway.connected) {
      return res.status(503).json({ ok: false, error: 'gateway not connected' })
    }
    const matchedMethod = descriptor.methods.find((method) => gateway.featureMethods.includes(method))
    if (!matchedMethod) {
      return res.status(400).json({ ok: false, error: 'current gateway does not expose this action' })
    }
    const result = await tryRpc(matchedMethod, req.body ?? {})
    if (result.ok) {
      emitPanelAudit(
        'control',
        'info',
        `控制动作成功：${descriptor.label}`,
        `method=${matchedMethod}`,
        `control.action.${action}.ok`,
        { action, method: matchedMethod },
      )
      emitPanelRealtimeEvent(`system.action.${action}`, { method: matchedMethod })
      res.json({
        ok: true,
        data: {
          action,
          method: matchedMethod,
          result: result.data,
        },
      })
    } else {
      emitPanelAudit(
        'control',
        'danger',
        `控制动作失败：${descriptor.label}`,
        result.error || '未知错误',
        `control.action.${action}.failed`,
        { action, method: matchedMethod, error: result.error },
      )
      res.status(502).json(result)
    }
  })

  // ── 面板 → Gateway 连接地址（与 openclaw.json 无关；持久化在 .openclaw-panel/gateway-target.json） ──
  router.get('/settings/panel-gateway', (_req, res) => {
    const wsUrl = gateway.getGatewayUrl()
    res.json({
      ok: true,
      data: {
        wsUrl,
        displayUrl: wsUrlToHttpDisplay(wsUrl),
        source: panelGatewaySource(),
      },
    })
  })

  router.post('/settings/panel-gateway', (req, res) => {
    if (denyMutationWhenBlocked(res, 'update panel gateway target')) return
    const raw = req.body?.url
    if (typeof raw !== 'string' || !raw.trim()) {
      return res.status(400).json({ ok: false, error: 'body.url 必填（可为 http(s):// 或 ws(s)://）' })
    }
    try {
      const wsUrl = normalizeGatewayWsUrl(raw)
      writePanelGatewayUrl(wsUrl)
      gateway.reconnectToGatewayUrl(wsUrl)
      emitPanelAudit(
        'panel',
        'info',
        '面板 Gateway 地址已更新',
        wsUrlToHttpDisplay(wsUrl),
        'panel.gateway.set_ok',
        { displayUrl: wsUrlToHttpDisplay(wsUrl) },
      )
      res.json({
        ok: true,
        data: {
          wsUrl,
          displayUrl: wsUrlToHttpDisplay(wsUrl),
          source: 'panel' as const,
        },
      })
    } catch (e: any) {
      emitPanelAudit(
        'panel',
        'danger',
        '面板 Gateway 地址更新失败',
        e?.message || '无效的 URL',
        'panel.gateway.set_failed',
        { error: e?.message },
      )
      res.status(400).json({ ok: false, error: e?.message || '无效的 URL' })
    }
  })

  router.delete('/settings/panel-gateway', (_req, res) => {
    if (denyMutationWhenBlocked(res, 'clear panel gateway target')) return
    clearPanelGatewayFile()
    const wsUrl = normalizeGatewayWsUrl(opts.resolveInitialGatewayUrl())
    gateway.reconnectToGatewayUrl(wsUrl)
    emitPanelAudit(
      'panel',
      'info',
      '面板 Gateway 覆盖已清除',
      `已回退为 ${wsUrlToHttpDisplay(wsUrl)}`,
      'panel.gateway.clear_ok',
      { source: panelGatewaySource() },
    )
    res.json({
      ok: true,
      data: {
        wsUrl,
        displayUrl: wsUrlToHttpDisplay(wsUrl),
        source: panelGatewaySource(),
      },
    })
  })

  router.get('/settings/panel-policy', (_req, res) => {
    res.json({
      ok: true,
      data: getPanelPolicy(),
    })
  })

  router.put('/settings/panel-policy', (req, res) => {
    const next = writePanelOperationPolicy({
      readOnly: !!req.body?.readOnly,
      allowMutations: !!req.body?.allowMutations,
    })
    emitPanelAudit(
      'policy',
      'info',
      '面板操作策略已更新',
      `readOnly=${next.readOnly}，allowMutations=${next.allowMutations}`,
      'panel.policy.updated',
      { readOnly: next.readOnly, allowMutations: next.allowMutations },
    )
    res.json({
      ok: true,
      data: next,
    })
  })

  // ── 系统资源 ──
  router.get('/system/resources', async (_req, res) => {
    const base = getSystemResources()
    const presence = gateway.snapshot?.presence ?? gateway.healthCache?.presence ?? []
    let nodeCountOverride: number | null = null
    if (gateway.featureMethods.includes('node.list')) {
      const nodes = await tryRpc('node.list')
      if (nodes.ok) {
        nodeCountOverride = extractNodeCount(nodes.data)
      }
    }
    res.json({ ok: true, data: attachGatewayTarget(base, presence, gateway.featureMethods, nodeCountOverride) })
  })

  // ── Gateway 状态（snapshot 优先 + RPC 补充） ──
  router.get('/gateway/status', async (_req, res) => {
    if (gateway.hasScopes) {
      return rpc(_req, res, 'status')
    }
    const snap = gateway.snapshot
    const health = gateway.healthCache
    if (!snap && !health) {
      return res.json({ ok: true, data: null, source: 'none' })
    }
    res.json({
      ok: true,
      source: 'snapshot',
      data: {
        version: snap?.updateAvailable?.currentVersion ?? null,
        latestVersion: snap?.updateAvailable?.latestVersion ?? null,
        uptimeMs: snap?.uptimeMs ?? 0,
        authMode: snap?.authMode ?? null,
        configPath: snap?.configPath ?? null,
        presence: snap?.presence ?? [],
        health: health ?? snap?.health ?? null,
        updateAvailable: snap?.updateAvailable ?? null,
        sessionDefaults: snap?.sessionDefaults ?? null,
      },
    })
  })

  // ── Gateway 能力诊断 ──
  router.get('/gateway/capabilities', (_req, res) => {
    const methods = Array.isArray(gateway.featureMethods) ? gateway.featureMethods : []
    const resourceLike = methods.filter((name) =>
      /system|resource|metric|telemetry|node|host/i.test(name),
    )
    res.json({
      ok: true,
      data: {
        count: methods.length,
        methods,
        resourceLike,
      },
    })
  })

  // ── Agents ──
  router.get('/agents', async (req, res) => {
    if (gateway.hasScopes) {
      return rpc(req, res, 'agents.list')
    }
    const health = gateway.healthCache ?? gateway.snapshot?.health
    const agents = health?.agents ?? []
    res.json({ ok: true, source: 'snapshot', data: { agents } })
  })

  router.get('/agents/:id/identity', (req, res) =>
    rpc(req, res, 'agent.identity.get', { agentId: req.params.id })
  )
  router.get('/agents/:id/files/:name', async (req, res) => {
    const capabilities = listAgentFileCapabilities()
    if (!capabilities.get) {
      return res.status(501).json({ ok: false, error: 'current gateway does not expose agents.files.get' })
    }
    const agentId = req.params.id
    const fileName = req.params.name
    const result = await tryRpc('agents.files.get', { agentId, name: fileName })
    if (!result.ok) {
      emitPanelAudit(
        'persona',
        'danger',
        '人设文件读取失败',
        `${agentId} / ${fileName}：${result.error}`,
        'persona.file.read_failed',
        { agentId, fileName, error: result.error },
      )
      return res.status(502).json(result)
    }
    const root = asObject(result.data) ?? {}
    const file = asObject(root.file) ?? {}
    const policy = getPanelPolicy()
    const readOnlyReason = buildAgentFileReadOnlyReason(capabilities.set, policy)
    const missing = asBoolean(file.missing) ?? false
    const content = typeof file.content === 'string' ? file.content : ''
    res.json({
      ok: true,
      data: {
        agentId,
        fileName: asString(file.name) ?? fileName,
        exists: !missing,
        missing,
        content,
        source: 'gateway-agent-file',
        readOnly: readOnlyReason != null,
        fallbackReason: readOnlyReason,
        path: asString(file.path),
        size: file.size == null ? null : Number(file.size),
        updatedAtMs: file.updatedAtMs == null ? null : Number(file.updatedAtMs),
      },
    })
  })
  router.put('/agents/:id/files/:name', async (req, res) => {
    if (denyMutationWhenBlocked(res, `update agent file ${req.params.id}/${req.params.name}`)) return
    const capabilities = listAgentFileCapabilities()
    if (!capabilities.set) {
      return res.status(501).json({ ok: false, error: 'current gateway does not expose agents.files.set' })
    }
    const agentId = req.params.id
    const fileName = req.params.name
    const content = typeof req.body?.content === 'string' ? req.body.content : null
    if (content == null) {
      return res.status(400).json({ ok: false, error: 'body.content 必填且必须为字符串' })
    }
    const result = await tryRpc('agents.files.set', { agentId, name: fileName, content })
    if (!result.ok) {
      emitPanelAudit(
        'persona',
        'danger',
        '人设文件写入失败',
        `${agentId} / ${fileName}：${result.error}`,
        'persona.file.write_failed',
        { agentId, fileName, error: result.error },
      )
      return res.status(502).json(result)
    }
    const root = asObject(result.data) ?? {}
    const file = asObject(root.file) ?? {}
    emitPanelAudit(
      'persona',
      'info',
      '人设文件写入成功',
      `${agentId} / ${fileName}，约 ${content.length} 字符`,
      'persona.file.write_ok',
      { agentId, fileName, contentLength: content.length },
    )
    res.json({
      ok: true,
      data: {
        agentId,
        fileName: asString(file.name) ?? fileName,
        exists: true,
        missing: false,
        content: typeof file.content === 'string' ? file.content : content,
        source: 'gateway-agent-file',
        readOnly: false,
        fallbackReason: null,
        path: asString(file.path),
        size: file.size == null ? null : Number(file.size),
        updatedAtMs: file.updatedAtMs == null ? Date.now() : Number(file.updatedAtMs),
      },
    })
  })
  router.get('/agents/:id/persona-source', async (req, res) => {
    const agentId = req.params.id
    const capabilities = listAgentFileCapabilities()
    const policy = getPanelPolicy()
    const readOnlyReason = buildAgentFileReadOnlyReason(capabilities.set, policy)
    const filesList = capabilities.list ? await tryRpc('agents.files.list', { agentId }) : { ok: false as const, error: 'agents.files.list unavailable' }
    const files = filesList.ok ? normalizeAgentFileList(filesList.data) : []
    const identityResult = capabilities.identity ? await tryRpc('agent.identity.get', { agentId }) : { ok: false as const, error: 'agent.identity.get unavailable' }
    const identity = identityResult.ok
      ? (() => {
          const root = asObject(identityResult.data) ?? {}
          return {
            name: asString(root.name),
            avatar: asString(root.avatar),
            emoji: asString(root.emoji),
          }
        })()
      : null
    const PERSONA_PRESET = ['IDENTITY.md', 'PROMPT.md', 'SYSTEM.md', 'ROLE.md'] as const
    const listedNames = files.map((item) => item.name).filter((name): name is string => Boolean(name))
    const extraPersona = listedNames.filter((name) => {
      const lower = name.toLowerCase()
      const isTextLike = lower.endsWith('.md') || lower.endsWith('.txt')
      return isTextLike && !PERSONA_PRESET.includes(name as (typeof PERSONA_PRESET)[number])
    })
    const editableFileNames = [...new Set([...PERSONA_PRESET, ...extraPersona])].sort((a, b) => {
      const ia = PERSONA_PRESET.indexOf(a as (typeof PERSONA_PRESET)[number])
      const ib = PERSONA_PRESET.indexOf(b as (typeof PERSONA_PRESET)[number])
      if (ia >= 0 && ib >= 0) return ia - ib
      if (ia >= 0) return -1
      if (ib >= 0) return 1
      return a.localeCompare(b)
    })
    const preferredIdentity = files.find((item) => item.name === 'IDENTITY.md')
    res.json({
      ok: true,
      data: {
        agentId,
        source: 'gateway-agent-files',
        capabilities,
        readOnly: readOnlyReason != null,
        fallbackReason: readOnlyReason,
        preferredFileName: preferredIdentity?.name ?? 'IDENTITY.md',
        editableFileNames,
        files: files.map((item) => ({
          name: item.name,
          path: item.path ?? null,
          exists: !item.missing,
          missing: item.missing ?? false,
          size: item.size ?? null,
          updatedAtMs: item.updatedAtMs ?? null,
        })),
        identity,
      },
    })
  })
  router.put('/agents/:id/profile', async (req, res) => {
    if (denyMutationWhenBlocked(res, `update agent profile ${req.params.id}`)) return
    const agentId = req.params.id
    const result = await tryRpc('agents.update', { agentId, ...req.body })
    if (result.ok) {
      emitPanelAudit(
        'agent',
        'info',
        'Agent 资料已更新',
        agentId,
        'agent.profile.update_ok',
        { agentId },
      )
      res.json(result)
    } else {
      emitPanelAudit(
        'agent',
        'danger',
        'Agent 资料更新失败',
        `${agentId}：${result.error}`,
        'agent.profile.update_failed',
        { agentId, error: result.error },
      )
      res.status(502).json(result)
    }
  })
  router.put('/agents/:id/identity-name', async (req, res) => {
    if (denyMutationWhenBlocked(res, `update agent identity name ${req.params.id}`)) return
    const rawName = req.body?.name
    if (typeof rawName !== 'string' || !rawName.trim()) {
      return res.status(400).json({ ok: false, error: 'body.name 必填' })
    }
    try {
      const data = await writeAgentIdentityName(req.params.id, rawName)
      emitPanelAudit(
        'persona',
        'info',
        '人设文件写入成功（名称行）',
        `${req.params.id} / IDENTITY.md，已同步 Name 字段`,
        'persona.identity_name.write_ok',
        { agentId: req.params.id, fileName: 'IDENTITY.md' },
      )
      res.json({ ok: true, data })
    } catch (err: any) {
      const message = err?.message || '写入 IDENTITY.md 失败'
      emitPanelAudit(
        'persona',
        'danger',
        '人设文件写入失败（名称行）',
        `${req.params.id} / IDENTITY.md：${message}`,
        'persona.identity_name.write_failed',
        { agentId: req.params.id, fileName: 'IDENTITY.md', error: message },
      )
      res.status(502).json({ ok: false, error: message })
    }
  })

  // ── Models ──
  router.get('/models', (req, res) => rpc(req, res, 'models.list'))

  // ── Config ──
  router.get('/config', (req, res) => rpc(req, res, 'config.get'))
  router.get('/config/schema', (req, res) => rpc(req, res, 'config.schema'))
  router.put('/config', async (req, res) => {
    if (denyMutationWhenBlocked(res, 'set config')) return
    const bodyBytes = JSON.stringify(req.body ?? {}).length
    const result = await tryRpc('config.set', req.body)
    if (result.ok) {
      emitPanelAudit(
        'config',
        'info',
        '配置写入成功',
        `config.set，请求体约 ${bodyBytes} 字节`,
        'config.set.ok',
        { bodyBytes },
      )
      res.json(result)
    } else {
      emitPanelAudit(
        'config',
        'danger',
        '配置写入失败',
        result.error || '未知错误',
        'config.set.failed',
        { bodyBytes, error: result.error },
      )
      res.status(502).json(result)
    }
  })
  router.post('/config/apply', async (req, res) => {
    if (denyMutationWhenBlocked(res, 'apply config')) return
    const bodyBytes = JSON.stringify(req.body ?? {}).length
    const result = await tryRpc('config.apply', req.body)
    if (result.ok) {
      emitPanelAudit(
        'config',
        'info',
        '配置 apply 成功',
        `config.apply，请求体约 ${bodyBytes} 字节`,
        'config.apply.ok',
        { bodyBytes },
      )
      res.json(result)
    } else {
      emitPanelAudit(
        'config',
        'danger',
        '配置 apply 失败',
        result.error || '未知错误',
        'config.apply.failed',
        { bodyBytes, error: result.error },
      )
      res.status(502).json(result)
    }
  })

  // ── Sessions ──
  router.get('/sessions', (req, res) => {
    if (gateway.hasScopes) return rpc(req, res, 'sessions.list', req.query)
    const health = gateway.healthCache ?? gateway.snapshot?.health
    res.json({ ok: true, source: 'snapshot', data: { sessions: health?.sessions ?? {} } })
  })
  router.delete('/sessions/:key', async (req, res) => {
    if (denyMutationWhenBlocked(res, `delete session ${req.params.key}`)) return
    const key = req.params.key
    const result = await tryRpc('sessions.delete', { key })
    if (result.ok) {
      emitPanelAudit('session', 'info', '会话已删除', key, 'session.delete.ok', { key })
      emitPanelRealtimeEvent('session.deleted', { key })
      res.json(result)
    } else {
      emitPanelAudit('session', 'danger', '会话删除失败', `${key}：${result.error}`, 'session.delete.failed', {
        key,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })
  router.patch('/sessions/:key', async (req, res) => {
    if (denyMutationWhenBlocked(res, `patch session ${req.params.key}`)) return
    const key = req.params.key
    const result = await tryRpc('sessions.patch', { key, ...req.body })
    if (result.ok) {
      emitPanelAudit('session', 'info', '会话已 patch', key, 'session.patch.ok', { key })
      res.json(result)
    } else {
      emitPanelAudit('session', 'danger', '会话 patch 失败', `${key}：${result.error}`, 'session.patch.failed', {
        key,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })
  router.post('/sessions/:key/reset', async (req, res) => {
    if (denyMutationWhenBlocked(res, `reset session ${req.params.key}`)) return
    const key = req.params.key
    const result = await tryRpc('sessions.reset', { key })
    if (result.ok) {
      emitPanelAudit('session', 'info', '会话已重置', key, 'session.reset.ok', { key })
      emitPanelRealtimeEvent('session.reset', { key })
      res.json(result)
    } else {
      emitPanelAudit('session', 'danger', '会话重置失败', `${key}：${result.error}`, 'session.reset.failed', {
        key,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })
  router.post('/sessions/:key/send', async (req, res) => {
    if (denyMutationWhenBlocked(res, `send session message ${req.params.key}`)) return
    const key = req.params.key
    const message =
      typeof req.body?.message === 'string'
        ? req.body.message
        : typeof req.body?.text === 'string'
          ? req.body.text
          : ''
    const result = await tryRpc('sessions.send', { ...req.body, key })
    if (result.ok) {
      emitPanelAudit(
        'session',
        'info',
        '已向会话发送消息',
        `${key}，约 ${message.trim().length} 字符`,
        'session.send.ok',
        { key, messageLength: message.trim().length },
      )
      emitPanelRealtimeEvent('session.message.sent', {
        key,
        messagePreview: message.trim().slice(0, 120),
      })
      res.json(result)
    } else {
      emitPanelAudit('session', 'danger', '会话消息发送失败', `${key}：${result.error}`, 'session.send.failed', {
        key,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })

  // ── 用量 ──
  router.get('/usage', async (req, res) => {
    const result = await tryRpc('sessions.usage', req.query)
    if (!result.ok) return res.status(502).json(result)
    res.json({
      ok: true,
      data: normalizeUsagePayload(result.data, req.query as Record<string, unknown>),
    })
  })
  router.get('/usage/logs', async (req, res) => {
    const [logsResult, usageResult] = await Promise.all([
      tryRpc('sessions.usage.logs', req.query),
      tryRpc('sessions.usage', {}),
    ])
    if (!logsResult.ok && !usageResult.ok) {
      return res.status(502).json({
        ok: false,
        error: logsResult.error || usageResult.error || 'usage logs unavailable',
      })
    }
    res.json({
      ok: true,
      data: buildUsageLedgerPayload(
        logsResult.ok ? logsResult.data : null,
        usageResult.ok ? usageResult.data : null,
        req.query as Record<string, unknown>,
      ),
    })
  })
  router.get('/usage/timeseries', async (req, res) => {
    const result = await tryRpc('sessions.usage.timeseries', req.query)
    if (!result.ok) return res.status(502).json(result)
    res.json({
      ok: true,
      data: normalizeUsageTimeseriesPayload(result.data, req.query as Record<string, unknown>),
    })
  })
  router.get('/usage/cost', async (req, res) => {
    const result = await tryRpc('usage.cost', req.query)
    if (!result.ok) return res.status(502).json(result)
    const data = normalizeUsageCostPayload(result.data, req.query as Record<string, unknown>)
    for (const sig of collectUsageAuditSignals(data.daily)) {
      emitPanelAudit('usage', sig.level, sig.title, sig.detail, sig.code)
    }
    res.json({
      ok: true,
      data,
    })
  })

  // ── Channels ──
  router.get('/channels/status', async (_req, res) => {
    if (gateway.hasScopes) {
      return rpc(_req, res, 'channels.status', { probe: true, timeoutMs: 8000 })
    }
    const health = gateway.healthCache ?? gateway.snapshot?.health
    res.json({
      ok: true,
      source: 'snapshot',
      data: {
        channels: health?.channels ?? {},
        channelOrder: health?.channelOrder ?? [],
        channelLabels: health?.channelLabels ?? {},
      },
    })
  })

  // ── Skills ──
  router.get('/skills/status', (req, res) => rpc(req, res, 'skills.status'))
  router.post('/skills/install', async (req, res) => {
    if (denyMutationWhenBlocked(res, 'install skill')) return
    const result = await tryRpc('skills.install', req.body)
    if (result.ok) {
      emitPanelAudit('skills', 'info', 'Skill 安装已请求', 'skills.install', 'skills.install.ok', {})
      res.json(result)
    } else {
      emitPanelAudit('skills', 'danger', 'Skill 安装失败', result.error || '', 'skills.install.failed', {
        error: result.error,
      })
      res.status(502).json(result)
    }
  })
  router.post('/skills/update', async (req, res) => {
    if (denyMutationWhenBlocked(res, 'update skill')) return
    const result = await tryRpc('skills.update', req.body)
    if (result.ok) {
      emitPanelAudit('skills', 'info', 'Skill 更新已请求', 'skills.update', 'skills.update.ok', {})
      res.json(result)
    } else {
      emitPanelAudit('skills', 'danger', 'Skill 更新失败', result.error || '', 'skills.update.failed', {
        error: result.error,
      })
      res.status(502).json(result)
    }
  })

  // ── Tools ──
  router.get('/tools/catalog', (req, res) => rpc(req, res, 'tools.catalog'))

  // ── Logs ──
  router.get('/logs/tail', (req, res) => {
    const { limit, ...rest } = req.query as Record<string, string>
    rpc(req, res, 'logs.tail', { limit: parseInt(limit ?? '100', 10), ...rest })
  })

  // ── Cron ──
  router.get('/cron', (req, res) => rpc(req, res, 'cron.list'))
  router.get('/cron/status', (req, res) => rpc(req, res, 'cron.status'))
  router.get('/cron/runs', (req, res) => rpc(req, res, 'cron.runs', req.query))
  router.post('/cron', async (req, res) => {
    if (denyMutationWhenBlocked(res, 'add cron job')) return
    const result = await tryRpc('cron.add', req.body)
    if (result.ok) {
      emitPanelAudit('cron', 'info', 'Cron 任务已添加', 'cron.add', 'cron.add.ok', {})
      res.json(result)
    } else {
      emitPanelAudit('cron', 'danger', 'Cron 添加失败', result.error || '', 'cron.add.failed', { error: result.error })
      res.status(502).json(result)
    }
  })
  router.put('/cron/:id', async (req, res) => {
    if (denyMutationWhenBlocked(res, `update cron job ${req.params.id}`)) return
    const jobId = req.params.id
    const result = await tryRpc('cron.update', { jobId, patch: req.body })
    if (result.ok) {
      emitPanelAudit('cron', 'info', 'Cron 任务已更新', jobId, 'cron.update.ok', { jobId })
      res.json(result)
    } else {
      emitPanelAudit('cron', 'danger', 'Cron 更新失败', `${jobId}：${result.error}`, 'cron.update.failed', {
        jobId,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })
  router.delete('/cron/:id', async (req, res) => {
    if (denyMutationWhenBlocked(res, `remove cron job ${req.params.id}`)) return
    const jobId = req.params.id
    const result = await tryRpc('cron.remove', { jobId })
    if (result.ok) {
      emitPanelAudit('cron', 'info', 'Cron 任务已删除', jobId, 'cron.remove.ok', { jobId })
      res.json(result)
    } else {
      emitPanelAudit('cron', 'danger', 'Cron 删除失败', `${jobId}：${result.error}`, 'cron.remove.failed', {
        jobId,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })
  router.post('/cron/:id/run', async (req, res) => {
    if (denyMutationWhenBlocked(res, `run cron job ${req.params.id}`)) return
    const id = req.params.id
    const result = await tryRpc('cron.run', { id })
    if (result.ok) {
      emitPanelAudit('cron', 'info', 'Cron 任务已触发运行', id, 'cron.run.ok', { id })
      res.json(result)
    } else {
      emitPanelAudit('cron', 'danger', 'Cron 运行失败', `${id}：${result.error}`, 'cron.run.failed', {
        id,
        error: result.error,
      })
      res.status(502).json(result)
    }
  })

  // ── Nodes ──
  router.get('/nodes', (req, res) => rpc(req, res, 'node.list'))
  router.get('/nodes/diagnostics', async (_req, res) => {
    const methods = Array.isArray(gateway.featureMethods) ? gateway.featureMethods : []
    const listSupported = methods.includes('node.list')
    const describeSupported = methods.includes('node.describe')
    const invokeSupported = methods.includes('node.invoke')

    if (!listSupported) {
      return res.json({
        ok: true,
        data: {
          supported: false,
          describeSupported,
          invokeSupported,
          total: 0,
          onlineCount: 0,
          nodes: [],
          hint: '当前 Gateway 未暴露 node.list，无法诊断在线 node。',
        },
      })
    }

    const listed = await tryRpc('node.list')
    if (!listed.ok) {
      return res.status(502).json({ ok: false, error: listed.error })
    }

    const rawNodes = extractNodeList(listed.data)
    const normalized = await Promise.all(
      rawNodes.slice(0, 20).map(async (node) => {
        const nodeId = pickNodeId(node)
        const describe = nodeId ? await describeNode(nodeId) : null
        const online = inferNodeOnline(node, describe)
        return {
          nodeId: pickNodeId(node, describe),
          label: pickNodeLabel(node, describe),
          online,
          status: pickNodeStatus(node, describe),
          mode: asString(node.mode) ?? asString(describe?.mode),
          host: asString(node.host) ?? asString(describe?.host),
          ip: asString(node.ip) ?? asString(describe?.ip),
          platform: asString(node.platform) ?? asString(describe?.platform),
          keys: Object.keys(node),
          describeKeys: describe ? Object.keys(describe) : [],
        }
      }),
    )

    const onlineCount = normalized.filter((node) => node.online !== false).length
    res.json({
      ok: true,
      data: {
        supported: true,
        describeSupported,
        invokeSupported,
        total: normalized.length,
        onlineCount,
        nodes: normalized,
        hint:
          normalized.length > 0
            ? `已从 node.list 读到 ${normalized.length} 个节点；后续只要资源采集链路就绪即可切到远端宿主机指标。`
            : '当前 node.list 为空，说明 Gateway 虽具备 node transport，但没有任何在线 node。',
      },
    })
  })

  // ── Update ──
  router.post('/update/run', async (req, res) => {
    if (denyMutationWhenBlocked(res, 'run update')) return
    const result = await tryRpc('update.run', req.body)
    if (result.ok) {
      emitPanelAudit('control', 'info', '升级流程已触发', 'update.run', 'update.run.ok', {})
      res.json(result)
    } else {
      emitPanelAudit('control', 'danger', '升级触发失败', result.error || '', 'update.run.failed', { error: result.error })
      res.status(502).json(result)
    }
  })

  // ── Snapshot (原始数据) ──
  router.get('/snapshot', (_req, res) => {
    res.json({
      ok: true,
      data: {
        snapshot: gateway.snapshot,
        health: gateway.healthCache,
        connected: gateway.connected,
        hasScopes: gateway.hasScopes,
        pairingStatus: gateway.pairingStatus,
      },
    })
  })

  // ── 通用 RPC 透传 ──
  router.post('/rpc', async (req, res) => {
    const { method, params } = req.body
    if (!method) return res.status(400).json({ ok: false, error: 'method required' })
    if (isMutatingRpcMethod(method) && denyMutationWhenBlocked(res, `rpc ${method}`)) return
    const result = await tryRpc(method, params)
    if (isMutatingRpcMethod(method)) {
      recordRpcMutationAudit(method, params, result)
    }
    if (result.ok) {
      if (method === 'chat.send') {
        const sessionKey =
          typeof params?.sessionKey === 'string'
            ? params.sessionKey
            : ''
        const message =
          typeof params?.message === 'string'
            ? params.message
            : ''
        emitPanelRealtimeEvent('chat.message.sent', {
          sessionKey,
          messagePreview: message.trim().slice(0, 120),
        })
      }
      if (method === 'sessions.create') {
        const key = typeof params?.key === 'string' ? params.key : ''
        emitPanelRealtimeEvent('session.created', { key })
      }
      res.json(result)
    } else {
      res.status(502).json(result)
    }
  })

  return router
}
