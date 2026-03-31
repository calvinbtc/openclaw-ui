/**
 * 与 OpenClaw Gateway 的 WebSocket 客户端（设备密钥 + 配对 + JSON-RPC）。
 *
 * - 协议与 OpenClaw CLI/Control 侧一致：req/res 帧、operator scopes、配对轮询等
 * - `request(method, params)`：发往网关并等待对应 id 的响应（超时见 requestTimeout）
 * - 连接后会更新 snapshot / healthCache；事件名供 server/index.ts 广播给浏览器
 *
 * 修改握手或鉴权时需谨慎，避免与网关版本不兼容。
 */
import WebSocket from 'ws'
import { EventEmitter } from 'events'
import crypto from 'crypto'
import * as ed from '@noble/ed25519'
import fs from 'fs'
import path from 'path'
import { normalizeGatewayWsUrl } from './gateway-url'

ed.etc.sha512Async = async (msg: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-512', msg))

function toB64(buf: Uint8Array): string { return Buffer.from(buf).toString('base64url') }
function toHex(buf: Uint8Array): string { return Buffer.from(buf).toString('hex') }

export interface GatewayClientOptions {
  url: string
  token: string
  reconnectInterval?: number
  requestTimeout?: number
  dataDir?: string
}

interface PendingRequest {
  resolve: (v: any) => void
  reject: (e: any) => void
  timer: ReturnType<typeof setTimeout>
}

interface DeviceIdentity {
  secretKey: Uint8Array
  publicKey: Uint8Array
  deviceId: string
  publicKeyB64: string
}

const CLIENT_ID = 'cli'
const CLIENT_MODE = 'cli'
const SCOPES = ['operator.admin', 'operator.read', 'operator.write', 'operator.approvals', 'operator.pairing']

/** 单例由 server/index.ts 创建；Express 路由通过依赖注入使用同一实例 */
export class GatewayClient extends EventEmitter {
  private ws: WebSocket | null = null
  private opts: Required<GatewayClientOptions>
  private pending = new Map<string, PendingRequest>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private pairingProbeTimer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private _connected = false
  private _hasScopes = false
  private device: DeviceIdentity | null = null
  private useDeviceAuth = true
  private pairingProbeActive = false

  snapshot: any = null
  healthCache: any = null
  featureMethods: string[] = []
  pairingStatus: 'none' | 'pending' | 'approved' | 'failed' = 'none'

  constructor(opts: GatewayClientOptions) {
    super()
    this.opts = {
      reconnectInterval: 5000,
      requestTimeout: 30000,
      dataDir: '.openclaw-panel',
      ...opts,
    }
  }

  get connected() { return this._connected }
  get hasScopes() { return this._hasScopes }

  /** 当前正在使用的 Gateway WebSocket 地址（可能与启动时不同，若已在设置中切换） */
  getGatewayUrl(): string {
    return this.opts.url
  }

  /**
   * 更新 Gateway 地址并立即重连。用于面板「保存并重连」；不写 openclaw.json，仅影响本面板 Node 进程。
   */
  reconnectToGatewayUrl(rawUrl: string): void {
    if (this.closed) return
    const url = normalizeGatewayWsUrl(rawUrl)
    this.opts.url = url
    this.pairingStatus = 'none'
    this._hasScopes = false
    this.stopPairingProbe()
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.ws) {
      try {
        this.ws.removeAllListeners()
        this.ws.close()
      } catch { /* ignore */ }
      this.ws = null
    }
    this._connected = false
    this.flushPending(new Error('gateway URL changed'))
    this.useDeviceAuth = true
    this.connect()
  }

  async start() {
    this.closed = false
    await this.loadOrCreateDevice()
    this.connect()
  }

  stop() {
    this.closed = true
    this._connected = false
    this._hasScopes = false
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    if (this.pairingProbeTimer) { clearTimeout(this.pairingProbeTimer); this.pairingProbeTimer = null }
    this.pairingProbeActive = false
    if (this.ws) { this.ws.close(); this.ws = null }
    this.flushPending(new Error('client stopped'))
  }

  /** 向已连接的 Gateway 发送一条 JSON-RPC 并等待结果（未连接则抛错） */
  async request(method: string, params: any = {}): Promise<any> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN)
      throw new Error('gateway not connected')
    const id = crypto.randomUUID()
    const msg = { type: 'req', id, method, params }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`timeout: ${method}`))
      }, this.opts.requestTimeout)
      this.pending.set(id, { resolve, reject, timer })
      this.ws!.send(JSON.stringify(msg))
    })
  }

  // ── Device Identity ──

  private async loadOrCreateDevice() {
    const dir = this.opts.dataDir
    const file = path.join(dir, 'device.json')
    try {
      if (fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, 'utf-8'))
        const sk = Buffer.from(data.secretKey, 'base64url')
        const pk = Buffer.from(data.publicKey, 'base64url')
        this.device = {
          secretKey: new Uint8Array(sk),
          publicKey: new Uint8Array(pk),
          deviceId: data.deviceId,
          publicKeyB64: data.publicKey,
        }
        console.log('[device] 已加载设备标识:', this.device.deviceId.slice(0, 12) + '...')
        return
      }
    } catch { /* regenerate */ }

    const secretKey = crypto.getRandomValues(new Uint8Array(32))
    const publicKey = await ed.getPublicKeyAsync(secretKey)
    const deviceId = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', publicKey)))

    this.device = { secretKey, publicKey, deviceId, publicKeyB64: toB64(publicKey) }

    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, JSON.stringify({
      secretKey: toB64(secretKey),
      publicKey: toB64(publicKey),
      deviceId,
    }), 'utf-8')
    console.log('[device] 已创建新设备标识:', deviceId.slice(0, 12) + '...')
  }

  private async signConnect(nonce: string) {
    if (!this.device) throw new Error('device not initialized')
    const signedAt = Date.now()
    const msg = ['v2', this.device.deviceId, CLIENT_ID, CLIENT_MODE, 'operator',
      SCOPES.join(','), String(signedAt), this.opts.token, nonce].join('|')
    const sig = await ed.signAsync(new TextEncoder().encode(msg), this.device.secretKey)
    return {
      id: this.device.deviceId,
      publicKey: this.device.publicKeyB64,
      signature: toB64(sig),
      signedAt,
      nonce,
    }
  }

  // ── WebSocket Connection ──

  private connect() {
    if (this.closed) return
    try {
      const httpOrigin = this.opts.url.replace(/^ws/, 'http')
      this.ws = new WebSocket(this.opts.url, {
        origin: httpOrigin,
        headers: { Origin: httpOrigin },
      })
    } catch {
      this.scheduleReconnect()
      return
    }

    this.ws.on('open', () => {
      this.emit('ws-open')
    })

    this.ws.on('message', (data) => this.handleMessage(String(data)))

    this.ws.on('close', (code, reason) => {
      const wasConnected = this._connected
      this._connected = false
      this._hasScopes = false
      this.ws = null
      this.flushPending(new Error(`closed (${code})`))
      if (wasConnected) this.emit('disconnected', { code, reason: String(reason) })
      this.scheduleReconnect()
    })

    this.ws.on('error', (err) => this.emit('error', err))
  }

  private async handleMessage(raw: string) {
    let msg: any
    try { msg = JSON.parse(raw) } catch { return }

    // ── Challenge → Send connect ──
    if (msg.type === 'event' && msg.event === 'connect.challenge') {
      const nonce = msg.payload?.nonce || ''
      try {
        const id = crypto.randomUUID()
        const params: any = {
          minProtocol: 3, maxProtocol: 3,
          client: { id: CLIENT_ID, version: '1.0.0', platform: `node-${process.platform}`, mode: CLIENT_MODE },
          role: 'operator',
          scopes: SCOPES,
          auth: this.opts.token ? { token: this.opts.token } : undefined,
          caps: ['tool-events'],
        }
        if (this.useDeviceAuth && this.device) {
          params.device = await this.signConnect(nonce)
        }
        this.pending.set(id, {
          resolve: (result: any) => this.onConnectSuccess(result),
          reject: (err: any) => this.onConnectFail(err),
          timer: setTimeout(() => { this.pending.delete(id) }, 15000),
        })
        this.ws?.send(JSON.stringify({ type: 'req', id, method: 'connect', params }))
      } catch (err) {
        this.emit('connect-error', err)
      }
      return
    }

    // ── Events ──
    if (msg.type === 'event') {
      if (msg.event === 'health') {
        this.healthCache = msg.payload
      }
      this.emit('gateway-event', msg)
      return
    }

    // ── RPC responses ──
    if (msg.type === 'res') {
      const p = this.pending.get(msg.id)
      if (p) {
        clearTimeout(p.timer)
        this.pending.delete(msg.id)
        if (msg.ok === false || msg.error) {
          const errMsg = msg.error?.message || 'unknown error'
          const err: any = new Error(errMsg)
          err.code = msg.error?.code
          err.details = msg.error?.details
          p.reject(err)
        } else {
          p.resolve(msg.result ?? msg.payload ?? msg)
        }
      }
    }
  }

  private onConnectSuccess(result: any) {
    this._connected = true
    this.featureMethods = Array.isArray(result.features?.methods)
      ? result.features.methods.filter((item: unknown): item is string => typeof item === 'string')
      : []

    if (result.snapshot) {
      this.snapshot = result.snapshot
      if (result.snapshot.health) this.healthCache = result.snapshot.health
    }

    const limited = !this.useDeviceAuth && this.pairingStatus === 'pending'
    this.emit('connected', {
      version: result.server?.version,
      methods: this.featureMethods.length,
      snapshot: result.snapshot,
      limited,
    })

    this.request('status', {}).then(() => {
      this._hasScopes = true
      this.pairingStatus = 'approved'
      this.stopPairingProbe()
      this.emit('scopes-granted')
    }).catch((err: any) => {
      if (err.message?.includes('missing scope')) {
        this._hasScopes = false
        if (this.pairingStatus !== 'pending') {
          this.pairingStatus = 'pending'
          this.startPairingProbe()
        }
        console.log('[gateway] 已连接但缺少 operator scopes，等待设备配对批准')
        this.emit('pairing-needed')
      }
    })
  }

  private onConnectFail(err: any) {
    const code = err.details?.code || err.code
    if (code === 'PAIRING_REQUIRED' || code === 'NOT_PAIRED' || code === 'DEVICE_IDENTITY_REQUIRED') {
      this.pairingStatus = 'pending'
      if (this.useDeviceAuth) {
        console.log('[gateway] 设备配对等待批准，先用 token 获取基础数据...')
        this.useDeviceAuth = false
        this.startPairingProbe()
      }
      this.emit('pairing-needed')
    } else {
      this.emit('connect-error', err)
    }
  }

  /**
   * After PAIRING_REQUIRED, periodically probe with device auth on a
   * separate short-lived WebSocket. Once the Gateway approves the device,
   * reconnect the main connection with full scopes.
   */
  private startPairingProbe() {
    if (this.pairingProbeActive || this.closed) return
    this.pairingProbeActive = true
    console.log('[gateway] 启动后台配对探测（每 10s 检测一次）')
    this.schedulePairingProbe()
  }

  private stopPairingProbe() {
    this.pairingProbeActive = false
    if (this.pairingProbeTimer) { clearTimeout(this.pairingProbeTimer); this.pairingProbeTimer = null }
  }

  private schedulePairingProbe() {
    if (!this.pairingProbeActive || this.closed) return
    this.pairingProbeTimer = setTimeout(() => this.doPairingProbe(), 10000)
  }

  private async doPairingProbe() {
    if (!this.pairingProbeActive || this.closed || !this.device) return

    const httpOrigin = this.opts.url.replace(/^ws/, 'http')
    let probeWs: WebSocket | null = null
    const cleanup = () => { try { probeWs?.close() } catch {} }
    const timeout = setTimeout(() => { cleanup(); this.schedulePairingProbe() }, 12000)

    try {
      probeWs = new WebSocket(this.opts.url, { origin: httpOrigin, headers: { Origin: httpOrigin } })

      probeWs.on('error', () => { clearTimeout(timeout); cleanup(); this.schedulePairingProbe() })
      probeWs.on('close', () => { clearTimeout(timeout) })

      probeWs.on('message', async (data) => {
        let msg: any
        try { msg = JSON.parse(String(data)) } catch { return }

        if (msg.type === 'event' && msg.event === 'connect.challenge') {
          const nonce = msg.payload?.nonce || ''
          const id = crypto.randomUUID()
          const params: any = {
            minProtocol: 3, maxProtocol: 3,
            client: { id: CLIENT_ID, version: '1.0.0', platform: `node-${process.platform}`, mode: CLIENT_MODE },
            role: 'operator', scopes: SCOPES,
            auth: this.opts.token ? { token: this.opts.token } : undefined,
            caps: ['tool-events'],
            device: await this.signConnect(nonce),
          }
          probeWs?.send(JSON.stringify({ type: 'req', id, method: 'connect', params }))
          return
        }

        if (msg.type === 'res') {
          clearTimeout(timeout)
          if (msg.ok !== false && !msg.error) {
            console.log('[gateway] 配对探测成功！设备已批准，重新建立完整权限连接...')
            this.stopPairingProbe()
            cleanup()
            this.useDeviceAuth = true
            if (this.ws) { this.ws.close() }
          } else {
            const errCode = msg.error?.details?.code || msg.error?.code
            if (errCode === 'PAIRING_REQUIRED' || errCode === 'NOT_PAIRED') {
              cleanup()
              this.schedulePairingProbe()
            } else {
              console.log('[gateway] 配对探测异常:', msg.error?.message)
              cleanup()
              this.schedulePairingProbe()
            }
          }
        }
      })
    } catch {
      clearTimeout(timeout)
      cleanup()
      this.schedulePairingProbe()
    }
  }

  private flushPending(err: Error) {
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(err) }
    this.pending.clear()
  }

  private scheduleReconnect() {
    if (this.closed || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, this.opts.reconnectInterval)
  }
}
