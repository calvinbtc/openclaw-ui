/**
 * OpenClaw UI — Node 入口
 *
 * 职责：
 * - 维护与 OpenClaw Gateway 的 WebSocket（GatewayClient），执行 JSON-RPC 请求
 * - 暴露 HTTP `/api/*` 供浏览器 fetch（见 routes.ts）
 * - 暴露浏览器 WebSocket `/ws`：推送连接状态、health、系统资源；并转发 `type: rpc` 的调用
 *
 * 环境变量：OPENCLAW_GATEWAY_URL、OPENCLAW_TOKEN、SERVER_PORT（详见 .env.example）
 * 开发时由 Vite 将 /api、/ws 代理到本服务（vite.config.ts）
 * 生产时若检测到 dist/，本服务也可直接托管前端静态资源。
 */
import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import http from 'http'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'
import { WebSocketServer, type WebSocket } from 'ws'
import { GatewayClient } from './gateway-client'
import { createRouter } from './routes'
import { attachGatewayTarget, extractNodeCount, getSystemResources } from './system-monitor'
import { readPanelGatewayUrl } from './panel-settings'
import { normalizeGatewayWsUrl } from './gateway-url'

/** 优先级：`.openclaw-panel/gateway-target.json` > 环境变量 OPENCLAW_GATEWAY_URL > 默认本机 */
function resolveInitialGatewayUrl(): string {
  const raw =
    readPanelGatewayUrl() ||
    process.env.OPENCLAW_GATEWAY_URL?.trim() ||
    'ws://127.0.0.1:18789'
  try {
    return normalizeGatewayWsUrl(raw)
  } catch {
    return 'ws://127.0.0.1:18789'
  }
}

const GATEWAY_URL = resolveInitialGatewayUrl()
const GATEWAY_TOKEN = process.env.OPENCLAW_TOKEN || ''
const PORT = parseInt(process.env.SERVER_PORT || '18791', 10)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DIST_DIR = path.resolve(__dirname, '../dist')
const DIST_INDEX = path.join(DIST_DIR, 'index.html')
const HAS_DIST = fs.existsSync(DIST_INDEX)

const gateway = new GatewayClient({
  url: GATEWAY_URL,
  token: GATEWAY_TOKEN,
  reconnectInterval: 10000,
  requestTimeout: 30000,
})

gateway.on('connected', (info: any) => {
  console.log(`[gateway] 已连接 v${info.version ?? '?'} (${info.methods ?? 0} 个方法)`)
  if (info.limited) console.log('[gateway] 受限模式 (仅 snapshot 数据)')
  if (info.snapshot?.updateAvailable) {
    const u = info.snapshot.updateAvailable
    if (u.currentVersion !== u.latestVersion) {
      console.log(`[gateway] 有新版本: ${u.currentVersion} → ${u.latestVersion}`)
    }
  }
})

gateway.on('scopes-granted', () => {
  console.log('[gateway] Operator 权限已获取，所有 RPC 方法可用')
})

gateway.on('pairing-needed', () => {
  console.log('[gateway] 请在 OpenClaw Control / 网关管理界面中批准本设备的配对请求')
})

gateway.on('disconnected', ({ code }: { code: number }) => {
  console.log(`[gateway] 断开 (${code})`)
})

gateway.on('connect-error', (err: Error) => {
  console.error('[gateway] 连接错误:', err.message)
})

gateway.on('error', (err: Error) => {
  if (!err.message.includes('ECONNREFUSED')) {
    console.error('[gateway] WS 错误:', err.message)
  }
})

// ── Express：始终挂载 API；若检测到 dist/ 则顺带托管前端产物，便于单容器部署 ──
const app = express()
app.use(cors())
app.use(express.json())
app.use('/api', createRouter(gateway, {
  resolveInitialGatewayUrl,
  emitRealtimeEvent: (event) => {
    broadcast({
      type: 'panel-event',
      ...event,
      timestamp: Date.now(),
    })
  },
}))

if (HAS_DIST) {
  app.use(express.static(DIST_DIR))
  app.get(/^\/(?!api(?:\/|$)).*/, (req, res, next) => {
    if (req.path === '/ws') {
      return next()
    }
    res.sendFile(DIST_INDEX)
  })
}

const server = http.createServer(app)

// ── 浏览器 WebSocket：与前端 src/lib/ws.ts 约定消息类型（init、connection-state、rpc-result 等） ──
const wss = new WebSocketServer({ server, path: '/ws' })
const subscribers = new Set<WebSocket>()

wss.on('connection', (ws) => {
  subscribers.add(ws)

  ws.send(JSON.stringify({
    type: 'init',
    connected: gateway.connected,
    hasScopes: gateway.hasScopes,
    pairingStatus: gateway.pairingStatus,
    snapshot: gateway.snapshot,
    health: gateway.healthCache,
    timestamp: Date.now(),
  }))

  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(String(raw))
      if (msg.type === 'rpc') {
        try {
          const result = await gateway.request(msg.method, msg.params)
          ws.send(JSON.stringify({ type: 'rpc-result', id: msg.id, ok: true, data: result }))
        } catch (err: any) {
          ws.send(JSON.stringify({ type: 'rpc-result', id: msg.id, ok: false, error: err.message }))
        }
      }
    } catch { /* ignore */ }
  })

  ws.on('close', () => { subscribers.delete(ws) })
})

/** 向所有已连接的浏览器推送（连接状态、health 更新、系统资源等） */
function broadcast(msg: any) {
  const data = JSON.stringify(msg)
  for (const ws of subscribers) {
    if (ws.readyState === 1) ws.send(data)
  }
}

gateway.on('gateway-event', (event: any) => {
  broadcast({ type: 'gateway-event', ...event })
})

gateway.on('connected', (info: any) => {
  broadcast({ type: 'connection-state', connected: true, hasScopes: gateway.hasScopes, pairingStatus: gateway.pairingStatus, info })
})

gateway.on('disconnected', () => {
  broadcast({ type: 'connection-state', connected: false, hasScopes: false })
})

gateway.on('scopes-granted', () => {
  broadcast({ type: 'connection-state', connected: true, hasScopes: true, pairingStatus: 'approved' })
})

gateway.on('pairing-needed', () => {
  broadcast({ type: 'pairing-needed' })
})

setInterval(async () => {
  const base = getSystemResources()
  const presence = gateway.snapshot?.presence ?? gateway.healthCache?.presence ?? []
  let nodeCountOverride: number | null = null
  if (gateway.featureMethods.includes('node.list')) {
    try {
      const nodes = await gateway.request('node.list', {})
      nodeCountOverride = extractNodeCount(nodes)
    } catch {
      nodeCountOverride = null
    }
  }
  broadcast({
    type: 'system-resources',
    data: attachGatewayTarget(base, presence, gateway.featureMethods, nodeCountOverride),
    timestamp: Date.now(),
  })
}, 3000)

// ── 启动 ──
gateway.start()

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n[server] OpenClaw 控制面板后端已启动`)
  console.log(`[server] HTTP: http://localhost:${PORT}/api`)
  console.log(`[server] WS:   ws://localhost:${PORT}/ws`)
  if (HAS_DIST) {
    console.log(`[server] UI:   http://localhost:${PORT}/`)
  } else {
    console.log('[server] UI:   未检测到 dist/，当前仅提供 /api 与 /ws')
  }
  console.log(`[server] Gateway: ${GATEWAY_URL}\n`)
})
