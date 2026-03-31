/**
 * 连接本仓库 Node 服务提供的 `/ws`（与 server/index.ts 中 WebSocketServer 一致）。
 *
 * 消息：`type` 字段区分（如 init、connection-state、system-resources、gateway-event、panel-event）。
 * `panel-event` 含 `event` 子字段：`panel.audit`（用量/人设等审计）、`intervention.updated`（人工介入记录变更后刷新）。
 * 页面初始化后 useGatewayStore.init() 会注册监听器；断线约 3s 自动重连。
 */
type MessageHandler = (msg: any) => void

class WsClient {
  private ws: WebSocket | null = null
  private handlers = new Map<string, Set<MessageHandler>>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null

  connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${protocol}//${location.host}/ws`

    try {
      this.ws = new WebSocket(url)
    } catch {
      this.scheduleReconnect()
      return
    }

    this.ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data)
        const type = msg.type || msg.event
        this.handlers.get(type)?.forEach(fn => fn(msg))
        this.handlers.get('*')?.forEach(fn => fn(msg))
      } catch { /* ignore */ }
    }

    this.ws.onclose = () => {
      this.ws = null
      this.scheduleReconnect()
    }

    this.ws.onerror = () => {}
  }

  on(type: string, handler: MessageHandler) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set())
    this.handlers.get(type)!.add(handler)
    return () => { this.handlers.get(type)?.delete(handler) }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, 3000)
  }
}

export const wsClient = new WsClient()
