import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import http from 'http'
import { WebSocketServer, type WebSocket } from 'ws'
import { GatewayClient } from './gateway-client'
import { createRouter } from './routes'
import { getSystemResources } from './system-monitor'

const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL || 'ws://192.168.1.196:18789'
const GATEWAY_TOKEN = process.env.OPENCLAW_TOKEN || ''
const PORT = parseInt(process.env.SERVER_PORT || '18791', 10)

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
  console.log('[gateway] 请在 OpenClaw Control 面板 (http://192.168.1.196:18789) 中批准设备配对')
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

// ── Express ──
const app = express()
app.use(cors())
app.use(express.json())
app.use('/api', createRouter(gateway))

const server = http.createServer(app)

// ── WebSocket 服务 ──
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

setInterval(() => {
  broadcast({ type: 'system-resources', data: getSystemResources(), timestamp: Date.now() })
}, 3000)

// ── 启动 ──
gateway.start()

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n[server] OpenClaw 控制面板后端已启动`)
  console.log(`[server] HTTP: http://localhost:${PORT}/api`)
  console.log(`[server] WS:   ws://localhost:${PORT}/ws`)
  console.log(`[server] Gateway: ${GATEWAY_URL}\n`)
})
