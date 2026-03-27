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
import { getSystemResources } from './system-monitor'
import { wsUrlToHttpDisplay, normalizeGatewayWsUrl } from './gateway-url'
import { writePanelGatewayUrl, clearPanelGatewayFile, panelGatewaySource } from './panel-settings'

export interface CreateRouterOptions {
  /** 清除面板覆盖文件后，用于回退的 Gateway URL（env 或默认） */
  resolveInitialGatewayUrl: () => string
}

export function createRouter(gateway: GatewayClient, opts: CreateRouterOptions): Router {
  const router = Router()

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

  // ── 健康 / 连接状态 ──
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      connected: gateway.connected,
      hasScopes: gateway.hasScopes,
      pairingStatus: gateway.pairingStatus,
    })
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
    const raw = req.body?.url
    if (typeof raw !== 'string' || !raw.trim()) {
      return res.status(400).json({ ok: false, error: 'body.url 必填（可为 http(s):// 或 ws(s)://）' })
    }
    try {
      const wsUrl = normalizeGatewayWsUrl(raw)
      writePanelGatewayUrl(wsUrl)
      gateway.reconnectToGatewayUrl(wsUrl)
      res.json({
        ok: true,
        data: {
          wsUrl,
          displayUrl: wsUrlToHttpDisplay(wsUrl),
          source: 'panel' as const,
        },
      })
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || '无效的 URL' })
    }
  })

  router.delete('/settings/panel-gateway', (_req, res) => {
    clearPanelGatewayFile()
    const wsUrl = normalizeGatewayWsUrl(opts.resolveInitialGatewayUrl())
    gateway.reconnectToGatewayUrl(wsUrl)
    res.json({
      ok: true,
      data: {
        wsUrl,
        displayUrl: wsUrlToHttpDisplay(wsUrl),
        source: panelGatewaySource(),
      },
    })
  })

  // ── 系统资源 ──
  router.get('/system/resources', (_req, res) => {
    res.json({ ok: true, data: getSystemResources() })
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

  // ── Models ──
  router.get('/models', (req, res) => rpc(req, res, 'models.list'))

  // ── Config ──
  router.get('/config', (req, res) => rpc(req, res, 'config.get'))
  router.get('/config/schema', (req, res) => rpc(req, res, 'config.schema'))
  router.put('/config', (req, res) => rpc(req, res, 'config.set', req.body))
  router.post('/config/apply', (req, res) => rpc(req, res, 'config.apply', req.body))

  // ── Sessions ──
  router.get('/sessions', (req, res) => {
    if (gateway.hasScopes) return rpc(req, res, 'sessions.list', req.query)
    const health = gateway.healthCache ?? gateway.snapshot?.health
    res.json({ ok: true, source: 'snapshot', data: { sessions: health?.sessions ?? {} } })
  })
  router.delete('/sessions/:key', (req, res) =>
    rpc(req, res, 'sessions.delete', { key: req.params.key })
  )
  router.patch('/sessions/:key', (req, res) =>
    rpc(req, res, 'sessions.patch', { key: req.params.key, ...req.body })
  )
  router.post('/sessions/:key/reset', (req, res) =>
    rpc(req, res, 'sessions.reset', { key: req.params.key })
  )

  // ── 用量 ──
  router.get('/usage', (req, res) => rpc(req, res, 'sessions.usage', req.query))
  router.get('/usage/logs', (req, res) => rpc(req, res, 'sessions.usage.logs', req.query))
  router.get('/usage/timeseries', (req, res) => rpc(req, res, 'sessions.usage.timeseries', req.query))
  router.get('/usage/cost', (req, res) => rpc(req, res, 'usage.cost', req.query))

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
  router.post('/skills/install', (req, res) => rpc(req, res, 'skills.install', req.body))
  router.post('/skills/update', (req, res) => rpc(req, res, 'skills.update', req.body))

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
  router.post('/cron', (req, res) => rpc(req, res, 'cron.add', req.body))
  router.put('/cron/:id', (req, res) =>
    rpc(req, res, 'cron.update', { jobId: req.params.id, patch: req.body })
  )
  router.delete('/cron/:id', (req, res) =>
    rpc(req, res, 'cron.remove', { jobId: req.params.id })
  )
  router.post('/cron/:id/run', (req, res) =>
    rpc(req, res, 'cron.run', { id: req.params.id })
  )

  // ── Nodes ──
  router.get('/nodes', (req, res) => rpc(req, res, 'node.list'))

  // ── Update ──
  router.post('/update/run', (req, res) => rpc(req, res, 'update.run', req.body))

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
    await rpc(req, res, method, params)
  })

  return router
}
