/**
 * 全局 Gateway 连接与快照状态（Zustand）。
 *
 * - init：订阅 wsClient 事件，并调用 refresh() 用 REST 补齐 agents/channels 等
 * - 与「本地草稿」无关；Providers/Channels/AgentMatrix 等页的草稿见 src/lib/local-draft.ts
 */
import { create } from 'zustand'
import { api } from '@/lib/api'
import { wsClient } from '@/lib/ws'
import { usePanelAuditStore } from '@/stores/panel-audit'
import { usePanelInterventionsStore } from '@/stores/panel-interventions'

interface GatewayState {
  connected: boolean
  hasScopes: boolean
  pairingStatus: string

  gatewayData: any | null
  agents: any[]
  channels: any
  channelOrder: string[]
  channelLabels: Record<string, string>
  sessions: any
  systemResources: {
    cpuUsage: number
    memoryUsage: number
    memoryTotal: number
    diskUsage: number
    diskTotal: number
    source: 'panel-local' | 'shared-host'
    sourceLabel: string
    sourceHost: string
    targetHost: string | null
    targetIp: string | null
    targetPlatform: string | null
    targetLabel: string
    sameHostDeployment: boolean
    remoteMetricsAvailable: boolean
    remoteMetricsHint: string
    nodeTransportAvailable: boolean
    connectedNodeCount: number
    nodeCountSource: 'presence' | 'node.list'
  } | null
  updateAvailable: { currentVersion: string; latestVersion: string } | null
  presence: any[]

  loading: boolean
  error: string | null
  initialized: boolean

  init: () => void
  refresh: () => Promise<void>
}

function normalizeGatewayAgents(raw: unknown, defaultAgentId?: string | null): any[] {
  if (!Array.isArray(raw)) return []
  const deduped = new Map<string, any>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const agent = item as Record<string, unknown>
    const agentId =
      (typeof agent.agentId === 'string' && agent.agentId.trim()) ||
      (typeof agent.id === 'string' && agent.id.trim()) ||
      ''
    if (!agentId) continue
    deduped.set(agentId, {
      ...agent,
      agentId,
      id: agentId,
      isDefault: agentId === defaultAgentId || agent.isDefault === true,
      displayName:
        (typeof agent.displayName === 'string' && agent.displayName.trim()) ||
        (typeof agent.name === 'string' && agent.name.trim()) ||
        (typeof agent.label === 'string' && agent.label.trim()) ||
        agentId,
    })
  }
  return [...deduped.values()]
}

function mergeGatewayAgents(current: unknown, incoming: unknown, defaultAgentId?: string | null): any[] {
  const base = normalizeGatewayAgents(current, defaultAgentId)
  const next = normalizeGatewayAgents(incoming, defaultAgentId)
  if (base.length === 0) return next
  if (next.length === 0) return base

  const merged = new Map<string, any>()
  for (const agent of base) {
    merged.set(agent.agentId, agent)
  }
  for (const agent of next) {
    merged.set(agent.agentId, {
      ...(merged.get(agent.agentId) ?? {}),
      ...agent,
      agentId: agent.agentId,
      id: agent.agentId,
      isDefault: agent.agentId === defaultAgentId || agent.isDefault === true,
    })
  }
  return [...merged.values()]
}

export const useGatewayStore = create<GatewayState>((set, get) => ({
  connected: false,
  hasScopes: false,
  pairingStatus: 'none',

  gatewayData: null,
  agents: [],
  channels: {},
  channelOrder: [],
  channelLabels: {},
  sessions: null,
  systemResources: null,
  updateAvailable: null,
  presence: [],

  loading: true,
  error: null,
  initialized: false,

  init: () => {
    if (get().initialized) {
      if (!get().connected && !get().loading) get().refresh()
      return
    }
    set({ initialized: true })
    wsClient.connect()

    wsClient.on('init', (msg: any) => {
      set({
        connected: msg.connected,
        hasScopes: msg.hasScopes,
        pairingStatus: msg.pairingStatus,
      })
      if (msg.snapshot) {
        applySnapshot(set, msg.snapshot)
      }
      if (msg.health) {
        applyHealth(set, msg.health)
      }
    })

    wsClient.on('connection-state', (msg: any) => {
      set({
        connected: msg.connected,
        hasScopes: msg.hasScopes ?? get().hasScopes,
        pairingStatus: msg.pairingStatus ?? get().pairingStatus,
      })
    })

    wsClient.on('system-resources', (msg: any) => {
      set({ systemResources: msg.data })
    })

    wsClient.on('gateway-event', (msg: any) => {
      if (msg.event === 'health') {
        applyHealth(set, msg.payload)
      }
    })

    wsClient.on('pairing-needed', () => {
      set({ pairingStatus: 'pending' })
    })

    wsClient.on('panel-event', (msg: any) => {
      if (msg?.event === 'intervention.updated') {
        void usePanelInterventionsStore.getState().hydrate()
        return
      }
      if (msg?.event !== 'panel.audit') return
      const p = msg?.payload
      if (!p || typeof p !== 'object') return
      const scope = p.scope
      if (scope !== 'usage' && scope !== 'persona') return
      const level = p.level
      if (level !== 'info' && level !== 'warning' && level !== 'danger') return
      const title = typeof p.title === 'string' ? p.title : '面板审计'
      const detail = typeof p.detail === 'string' ? p.detail : ''
      const code = typeof p.code === 'string' && p.code ? p.code : undefined
      usePanelAuditStore.getState().record({
        ts: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
        scope,
        level,
        title,
        detail,
        code,
      })
    })

    get().refresh()
  },

  /** 并行拉取 health、gateway 状态、agents、channels、本机资源；单路失败不阻断其余字段 */
  refresh: async () => {
    set({ loading: true, error: null })
    try {
      const results = await Promise.allSettled([
        api.health(),
        api.gatewayStatus(),
        api.agents(),
        api.channelsStatus(),
        api.systemResources(),
      ])

      const [health, gateway, agents, channels, resources] = results
      const updates: Partial<GatewayState> = { loading: false }

      if (health.status === 'fulfilled') {
        const h = health.value as any
        updates.connected = h.connected ?? false
        updates.hasScopes = h.hasScopes ?? false
        updates.pairingStatus = h.pairingStatus ?? 'none'
      }

      if (gateway.status === 'fulfilled') {
        const g = (gateway.value as any)
        if (g.data) {
          updates.gatewayData = g.data
          updates.updateAvailable = g.data.updateAvailable ?? null
          updates.presence = g.data.presence ?? []
          if (g.data.health) {
            const h = g.data.health
            const defaultAgentId =
              (typeof h.defaultId === 'string' && h.defaultId.trim()) ||
              (typeof h.mainKey === 'string' && h.mainKey.trim()) ||
              null
            updates.agents = normalizeGatewayAgents(h.agents, defaultAgentId)
            updates.channels = h.channels ?? {}
            updates.channelOrder = h.channelOrder ?? []
            updates.channelLabels = h.channelLabels ?? {}
            if (h.sessions) updates.sessions = h.sessions
          }
        }
      }

      if (agents.status === 'fulfilled') {
        const a = (agents.value as any)
        if (a.data) {
          const list = a.data.agents ?? (Array.isArray(a.data) ? a.data : [])
          const defaultAgentId =
            (typeof a.data.defaultId === 'string' && a.data.defaultId.trim()) ||
            (typeof a.data.mainKey === 'string' && a.data.mainKey.trim()) ||
            null
          const normalized = normalizeGatewayAgents(list, defaultAgentId)
          if (normalized.length > 0) {
            updates.agents = normalized
          }
        }
      }

      if (channels.status === 'fulfilled') {
        const c = (channels.value as any)
        if (c.data) {
          if (c.data.channels) updates.channels = c.data.channels
          if (c.data.channelOrder) updates.channelOrder = c.data.channelOrder
          if (c.data.channelLabels) updates.channelLabels = c.data.channelLabels
        }
      }

      if (resources.status === 'fulfilled') {
        const r = (resources.value as any)
        if (r.data) updates.systemResources = r.data
      }

      set(updates as any)
    } catch (err: any) {
      console.error('[gateway-store] refresh error:', err)
      set({ loading: false, error: err.message })
    }
  },
}))

function applySnapshot(set: any, snapshot: any) {
  if (!snapshot) return
  set({
    updateAvailable: snapshot.updateAvailable ?? null,
    presence: snapshot.presence ?? [],
  })
  if (snapshot.health) applyHealth(set, snapshot.health)
}

function applyHealth(set: any, health: any) {
  if (!health) return
  const defaultAgentId =
    (typeof health.defaultId === 'string' && health.defaultId.trim()) ||
    (typeof health.mainKey === 'string' && health.mainKey.trim()) ||
    null
  set((state: GatewayState) => ({
    agents: mergeGatewayAgents(state.agents, health.agents, defaultAgentId),
    channels: health.channels ?? {},
    channelOrder: health.channelOrder ?? [],
    channelLabels: health.channelLabels ?? {},
    sessions: health.sessions ?? null,
  }))
}
