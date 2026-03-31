import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
  GitFork,
  ArrowRight,
  MessageSquare,
  Clock,
  Bot,
  Users,
  Loader2,
  Lightbulb,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useGatewayStore } from '@/stores/gateway'
import { wsClient } from '@/lib/ws'
import { panelAuditScopeLabelZh, truncatePanelAuditOneLine } from '@/lib/panel-audit-ui'
import { useSearchParams } from 'react-router-dom'

type SessionUiStatus = 'working' | 'idle' | 'waiting' | 'error' | 'paused'

interface SessionRow {
  key: string
  displayName?: string
  label?: string
  status?: string
  model?: string
  totalTokens?: number
  runtimeMs?: number
  kind?: string
  updatedAt?: string | number
  messageCount?: number
  totalMessages?: number
  messages?: unknown
}

interface SessionChangeInfo {
  key: string
  reasons: string[]
}

interface InferredHandoff {
  fromKey: string
  toKey: string
  fromAgentId: string
  toAgentId: string
  fromChannelLabel: string
  toChannelLabel: string
  changedAtMs: number
  deltaMs: number
}

interface GatewayEventTrace {
  id: string
  event: string
  source: 'gateway' | 'panel'
  summary: string
  changedAtMs: number
}

interface CollaborationTimelineItem {
  id: string
  kind: 'session' | 'handoff' | 'event'
  changedAtMs: number
  title: string
  summary: string
  sessionKey?: string
  relatedSessionKeys?: string[]
  sourceLabel?: string
  badges: string[]
}

interface DecisionExplanation {
  id: string
  title: string
  summary: string
  confidence: 'high' | 'medium' | 'low'
  reasons: string[]
  fromKey: string
  toKey: string
}

const statusColors: Record<SessionUiStatus, string> = {
  working: 'bg-emerald-500',
  idle: 'bg-gray-400',
  waiting: 'bg-amber-500',
  error: 'bg-rose-500',
  paused: 'bg-blue-400',
}

const statusBorders: Record<SessionUiStatus, string> = {
  working: 'border-emerald-500 shadow-emerald-500/20',
  idle: 'border-gray-300',
  waiting: 'border-amber-500 shadow-amber-500/20',
  error: 'border-rose-500 shadow-rose-500/20',
  paused: 'border-blue-400',
}

const statusLabels: Record<SessionUiStatus, string> = {
  working: '工作中',
  idle: '空闲',
  waiting: '等待',
  error: '异常',
  paused: '已暂停',
}

function mapSessionStatus(s: string | undefined): SessionUiStatus {
  const x = (s ?? '').toLowerCase()
  if (x.includes('error') || x === 'failed') return 'error'
  if (x === 'running' || x === 'working' || x === 'active') return 'working'
  if (x === 'waiting' || x === 'pending') return 'waiting'
  if (x === 'paused') return 'paused'
  return 'idle'
}

function normalizeSessionsPayload(raw: unknown): SessionRow[] {
  if (!raw || typeof raw !== 'object') return []
  const o = raw as Record<string, unknown>
  const inner = (o.data as Record<string, unknown> | undefined)?.sessions ?? o.sessions
  if (Array.isArray(inner)) return inner as SessionRow[]
  if (inner && typeof inner === 'object') return Object.values(inner) as SessionRow[]
  return []
}

interface ParsedSessionKey {
  agentId: string
  channelGroup: string
  channelLabel: string
}

function parseSessionKey(key: string): ParsedSessionKey | null {
  const parts = key.split(':')
  if (parts[0] !== 'agent' || parts.length < 3) return null
  const agentId = parts[1]
  const rest = parts.slice(2)

  let channelGroup: string
  let channelLabel: string

  if (rest.length === 1 && rest[0] === 'main') {
    channelGroup = 'heartbeat'
    channelLabel = '心跳'
  } else if (rest[0] === 'cron') {
    channelGroup = 'cron'
    channelLabel = 'Cron'
  } else if (rest[0] === 'telegram' && rest[1] === 'direct') {
    channelGroup = 'telegram:direct'
    channelLabel = 'Telegram 私聊'
  } else if (rest[0] === 'telegram' && rest[1] === 'group') {
    channelGroup = 'telegram:group'
    channelLabel = 'Telegram 群组'
  } else {
    channelGroup = rest.join(':') || 'other'
    channelLabel = channelGroup
  }

  return { agentId, channelGroup, channelLabel }
}

function primaryAgentId(sessions: SessionRow[]): string {
  if (sessions.some((s) => parseSessionKey(s.key)?.agentId === 'main')) return 'main'
  const first = sessions[0] ? parseSessionKey(sessions[0].key) : null
  return first?.agentId ?? 'main'
}

function getUpdatedMs(s: SessionRow): number {
  const u = s.updatedAt
  if (u == null) return 0
  if (typeof u === 'number') return u
  const n = Date.parse(String(u))
  return Number.isNaN(n) ? 0 : n
}

function formatSessionTime(s: SessionRow): string {
  const u = s.updatedAt
  if (u == null || u === '') return '—'
  if (typeof u === 'number') {
    if (u < 1e12) return new Date(u * 1000).toLocaleString()
    return new Date(u).toLocaleString()
  }
  const n = Date.parse(String(u))
  return Number.isNaN(n) ? String(u) : new Date(n).toLocaleString()
}

function sessionMessageCount(s: SessionRow): number {
  if (typeof s.messageCount === 'number') return s.messageCount
  if (typeof s.totalMessages === 'number') return s.totalMessages
  if (Array.isArray(s.messages)) return s.messages.length
  return 0
}

function aggregateTotalMessages(sessions: SessionRow[]): number {
  return sessions.reduce((acc, s) => acc + sessionMessageCount(s), 0)
}

function sessionTitle(session: SessionRow): string {
  return session.label ?? session.displayName ?? session.key
}

function formatDeltaMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  const remain = seconds % 60
  return remain > 0 ? `${minutes} 分 ${remain} 秒` : `${minutes} 分`
}

interface TopologyChannelNode {
  channelGroup: string
  channelLabel: string
  sessionCount: number
  status: SessionUiStatus
  latestUpdatedMs: number
  active: boolean
  activeSessionCount: number
  recencyMs: number
  activityLevel: 'hot' | 'warm' | 'cool'
}

const ACTIVE_WINDOW_MS = 10 * 60 * 1000
const RECENT_CHANGE_MS = 12 * 1000

function sessionFingerprint(session: SessionRow): string {
  return [
    session.status ?? '',
    session.updatedAt ?? '',
    session.runtimeMs ?? '',
    session.totalTokens ?? '',
    sessionMessageCount(session),
  ].join('|')
}

function describeSessionChanges(prev: SessionRow | undefined, next: SessionRow): string[] {
  if (!prev) return ['新增会话']
  const reasons: string[] = []
  if ((prev.status ?? '') !== (next.status ?? '')) {
    reasons.push(`状态 ${prev.status ?? '—'} -> ${next.status ?? '—'}`)
  }
  const prevMessages = sessionMessageCount(prev)
  const nextMessages = sessionMessageCount(next)
  if (nextMessages > prevMessages) {
    reasons.push(`消息 +${nextMessages - prevMessages}`)
  }
  const prevTokens = typeof prev.totalTokens === 'number' ? prev.totalTokens : 0
  const nextTokens = typeof next.totalTokens === 'number' ? next.totalTokens : 0
  if (nextTokens > prevTokens) {
    reasons.push(`Token +${(nextTokens - prevTokens).toLocaleString('zh-CN')}`)
  }
  const prevRuntime = typeof prev.runtimeMs === 'number' ? prev.runtimeMs : 0
  const nextRuntime = typeof next.runtimeMs === 'number' ? next.runtimeMs : 0
  if (nextRuntime > prevRuntime) {
    reasons.push('运行时长推进')
  }
  if (sessionTitle(prev) !== sessionTitle(next)) {
    reasons.push('标题更新')
  }
  if (reasons.length === 0 && getUpdatedMs(next) !== getUpdatedMs(prev)) {
    reasons.push('会话刷新')
  }
  return reasons
}

function diffSessionChanges(prev: SessionRow[], next: SessionRow[]): SessionChangeInfo[] {
  const prevMap = new Map(prev.map((item) => [item.key, item]))
  const changed: SessionChangeInfo[] = []
  for (const item of next) {
    const previous = prevMap.get(item.key)
    const currentFingerprint = sessionFingerprint(item)
    const prevFingerprint = previous ? sessionFingerprint(previous) : null
    if (!prevFingerprint || prevFingerprint !== currentFingerprint) {
      changed.push({
        key: item.key,
        reasons: describeSessionChanges(previous, item),
      })
    }
  }
  return changed
}

function inferHandoffs(sessions: SessionRow[]): InferredHandoff[] {
  const MAX_HANDOFF_GAP_MS = 5 * 60 * 1000
  const ordered = [...sessions]
    .filter((session) => getUpdatedMs(session) > 0)
    .sort((a, b) => getUpdatedMs(a) - getUpdatedMs(b))

  const result: InferredHandoff[] = []
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1]
    const next = ordered[i]
    const prevParsed = parseSessionKey(prev.key)
    const nextParsed = parseSessionKey(next.key)
    if (!prevParsed || !nextParsed) continue
    if (prevParsed.agentId === nextParsed.agentId) continue
    const prevMs = getUpdatedMs(prev)
    const nextMs = getUpdatedMs(next)
    const deltaMs = nextMs - prevMs
    if (deltaMs < 0 || deltaMs > MAX_HANDOFF_GAP_MS) continue
    result.push({
      fromKey: prev.key,
      toKey: next.key,
      fromAgentId: prevParsed.agentId,
      toAgentId: nextParsed.agentId,
      fromChannelLabel: prevParsed.channelLabel,
      toChannelLabel: nextParsed.channelLabel,
      changedAtMs: nextMs,
      deltaMs,
    })
  }

  return result.sort((a, b) => b.changedAtMs - a.changedAtMs).slice(0, 8)
}

function summarizeGatewayEvent(msg: any): string {
  const payload = msg?.payload
  if (msg?.event === 'health' && payload && typeof payload === 'object') {
    const sessionCountRaw = (payload as { sessions?: unknown }).sessions
    const sessionCount = Array.isArray(sessionCountRaw)
      ? sessionCountRaw.length
      : sessionCountRaw && typeof sessionCountRaw === 'object'
        ? Object.keys(sessionCountRaw as Record<string, unknown>).length
        : 0
    const agentCount = Array.isArray((payload as { agents?: unknown }).agents)
      ? ((payload as { agents?: unknown[] }).agents?.length ?? 0)
      : 0
    return `health 快照：${agentCount} 个 Agent，${sessionCount} 个会话`
  }
  if (payload && typeof payload === 'object') {
    const keys = Object.keys(payload as Record<string, unknown>).slice(0, 3)
    return keys.length > 0 ? `payload 字段：${keys.join(' / ')}` : '收到网关事件'
  }
  return '收到网关事件'
}

function summarizePanelEvent(msg: any): string {
  const payload = msg?.payload
  const key =
    typeof payload?.key === 'string'
      ? payload.key
      : typeof payload?.sessionKey === 'string'
        ? payload.sessionKey
        : ''
  const preview = typeof payload?.messagePreview === 'string' ? payload.messagePreview : ''
  switch (msg?.event) {
    case 'session.created':
      return key ? `面板新建会话：${key}` : '面板新建会话'
    case 'session.deleted':
      return key ? `面板删除会话：${key}` : '面板删除会话'
    case 'session.reset':
      return key ? `面板重置会话：${key}` : '面板重置会话'
    case 'session.message.sent':
      return key ? `面板向会话发送消息：${key}${preview ? ` · ${preview}` : ''}` : '面板向会话发送消息'
    case 'chat.message.sent':
      return key ? `面板通过 chat.send 推送消息：${key}${preview ? ` · ${preview}` : ''}` : '面板通过 chat.send 推送消息'
    case 'panel.audit': {
      const t = typeof payload?.title === 'string' ? payload.title : '面板审计'
      const scopeRaw = typeof payload?.scope === 'string' ? payload.scope : ''
      const scopeZh = scopeRaw ? panelAuditScopeLabelZh(scopeRaw) : ''
      const detail = typeof payload?.detail === 'string' ? payload.detail.trim() : ''
      const code = typeof payload?.code === 'string' ? payload.code.trim() : ''
      const head = scopeZh ? `${t}（${scopeZh}）` : t
      if (detail && detail !== t) {
        return `${head} — ${truncatePanelAuditOneLine(detail, 72)}`
      }
      if (code) {
        return `${head} · ${code}`
      }
      return head
    }
    default:
      return '收到面板实时事件'
  }
}

function formatRelativeAge(ms: number): string {
  if (ms <= 0) return '未刷新'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} 秒前`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  return `${days} 天前`
}

function buildTopologyChannels(sessions: SessionRow[], hubAgentId: string): TopologyChannelNode[] {
  const now = Date.now()
  const map = new Map<string, {
    label: string
    count: number
    statuses: SessionUiStatus[]
    latestUpdatedMs: number
    activeSessionCount: number
  }>()

  for (const s of sessions) {
    const p = parseSessionKey(s.key)
    if (!p || p.agentId !== hubAgentId) continue
    const st = mapSessionStatus(s.status)
    const updatedMs = getUpdatedMs(s)
    const cur = map.get(p.channelGroup)
    if (!cur) {
      map.set(p.channelGroup, {
        label: p.channelLabel,
        count: 1,
        statuses: [st],
        latestUpdatedMs: updatedMs,
        activeSessionCount: st === 'working' ? 1 : 0,
      })
    } else {
      cur.count += 1
      cur.statuses.push(st)
      cur.latestUpdatedMs = Math.max(cur.latestUpdatedMs, updatedMs)
      if (st === 'working') cur.activeSessionCount += 1
    }
  }

  const rank: SessionUiStatus[] = ['error', 'working', 'waiting', 'paused', 'idle']
  const pickWorst = (list: SessionUiStatus[]): SessionUiStatus => {
    let best = rank.indexOf('idle')
    for (const st of list) {
      const i = rank.indexOf(st)
      if (i >= 0 && i < best) best = i
    }
    return rank[best] ?? 'idle'
  }

  return [...map.entries()]
    .map(([channelGroup, v]) => {
      const status = pickWorst(v.statuses)
      const recencyMs = v.latestUpdatedMs > 0 ? Math.max(0, now - v.latestUpdatedMs) : Number.POSITIVE_INFINITY
      const active =
        status === 'working' ||
        (v.latestUpdatedMs > 0 && now - v.latestUpdatedMs <= ACTIVE_WINDOW_MS)
      const activityLevel: 'hot' | 'warm' | 'cool' =
        status === 'working' || recencyMs <= 2 * 60 * 1000
          ? 'hot'
          : recencyMs <= ACTIVE_WINDOW_MS
            ? 'warm'
            : 'cool'
      return {
        channelGroup,
        channelLabel: v.label,
        sessionCount: v.count,
        status,
        latestUpdatedMs: v.latestUpdatedMs,
        active,
        activeSessionCount: v.activeSessionCount,
        recencyMs,
        activityLevel,
      }
    })
    .sort((a, b) => a.channelLabel.localeCompare(b.channelLabel))
}

interface ChatLine {
  id: string
  role: string
  content: string
  time: string
}

function normalizeChatHistoryRpc(result: unknown): ChatLine[] {
  if (!result || typeof result !== 'object') return []
  const r = result as { ok?: boolean; data?: unknown; error?: string }
  if (r.ok === false) return []
  const d = r.data
  const arr = Array.isArray(d)
    ? d
    : d && typeof d === 'object'
      ? (d as { messages?: unknown; history?: unknown; items?: unknown }).messages ??
        (d as { history?: unknown }).history ??
        (d as { items?: unknown }).items ??
        []
      : []
  if (!Array.isArray(arr)) return []

  return arr.map((m: unknown, i: number) => {
    const x = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
    const role = String(x.role ?? x.from ?? x.sender ?? x.author ?? 'message')
    const content = String(x.content ?? x.text ?? x.body ?? x.message ?? '')
    const timeRaw = x.ts ?? x.timestamp ?? x.time ?? x.createdAt ?? x.at ?? ''
    const time =
      typeof timeRaw === 'number'
        ? new Date(timeRaw < 1e12 ? timeRaw * 1000 : timeRaw).toLocaleString()
        : timeRaw
          ? String(timeRaw)
          : ''
    return {
      id: String(x.id ?? i),
      role,
      content,
      time,
    }
  })
}

function TopologyView({
  sessions,
  hubAgentId,
  hubDisplayName,
  recentlyChangedKeys,
  highlightedSessionKey,
}: {
  sessions: SessionRow[]
  hubAgentId: string
  hubDisplayName: string
  recentlyChangedKeys: string[]
  highlightedSessionKey?: string
}) {
  const changedKeySet = useMemo(() => new Set(recentlyChangedKeys), [recentlyChangedKeys])
  const highlightedParsed = useMemo(
    () => (highlightedSessionKey ? parseSessionKey(highlightedSessionKey) : null),
    [highlightedSessionKey],
  )
  const channels = useMemo(
    () => buildTopologyChannels(sessions, hubAgentId),
    [sessions, hubAgentId],
  )
  const topologyStats = useMemo(() => {
    const totalSessions = channels.reduce((sum, item) => sum + item.sessionCount, 0)
    const activeSessions = channels.reduce((sum, item) => sum + item.activeSessionCount, 0)
    const hotChannels = channels.filter((item) => item.activityLevel === 'hot').length
    const warmChannels = channels.filter((item) => item.activityLevel === 'warm').length
    return { totalSessions, activeSessions, hotChannels, warmChannels }
  }, [channels])
  const changedChannelGroups = useMemo(() => {
    const groups = new Set<string>()
    for (const session of sessions) {
      if (!changedKeySet.has(session.key)) continue
      const parsed = parseSessionKey(session.key)
      if (parsed && parsed.agentId === hubAgentId) groups.add(parsed.channelGroup)
    }
    return groups
  }, [changedKeySet, hubAgentId, sessions])

  const hubSessions = sessions.filter((s) => parseSessionKey(s.key)?.agentId === hubAgentId)
  const hubLatestUpdatedMs = useMemo(
    () => hubSessions.reduce((best, cur) => Math.max(best, getUpdatedMs(cur)), 0),
    [hubSessions],
  )
  const hubStatus = useMemo(() => {
    if (hubSessions.length === 0) return mapSessionStatus(undefined)
    const statuses = hubSessions.map((s) => mapSessionStatus(s.status))
    const rank: SessionUiStatus[] = ['error', 'working', 'waiting', 'paused', 'idle']
    let best = rank.indexOf('idle')
    for (const st of statuses) {
      const i = rank.indexOf(st)
      if (i >= 0 && i < best) best = i
    }
    return rank[best] ?? 'idle'
  }, [hubSessions])
  const hubActive =
    hubStatus === 'working' ||
    (hubLatestUpdatedMs > 0 && Date.now() - hubLatestUpdatedMs <= ACTIVE_WINDOW_MS)
  const hubRecentlyChanged = hubSessions.some((session) => changedKeySet.has(session.key))
  const hubHighlighted = highlightedParsed?.agentId === hubAgentId

  return (
    <div className="space-y-8 py-4">
      <div className="flex justify-center">
        <div
          className={cn(
            'px-5 py-3 rounded-xl border-2 bg-card shadow-lg relative overflow-hidden transition-all',
            statusBorders[hubStatus],
            hubActive && 'topology-node-active',
            hubRecentlyChanged && 'ring-2 ring-primary/30',
            hubHighlighted && 'ring-2 ring-amber-400 border-amber-400/70',
          )}
        >
          {hubActive && <div className="topology-scan-line" />}
          {hubActive ? (
            <>
              <div className="topology-orbit-ring topology-orbit-ring-1" />
              <div className="topology-orbit-ring topology-orbit-ring-2" />
            </>
          ) : null}
          <div className="flex items-center gap-3">
            <div className={cn('w-3 h-3 rounded-full', statusColors[hubStatus], hubActive && 'topology-dot-pulse')} />
            <div>
              <p className="font-semibold text-sm flex items-center gap-2">
                <Bot className="w-4 h-4 text-muted-foreground" />
                {hubDisplayName}
                {hubRecentlyChanged ? (
                  <Badge variant="success" className="text-[10px]">
                    刚更新
                  </Badge>
                ) : null}
                {hubHighlighted ? (
                  <Badge variant="warning" className="text-[10px]">
                    任务定位
                  </Badge>
                ) : null}
              </p>
              <p className="text-[11px] text-muted-foreground">
                总协调 · {hubAgentId} · 最近刷新 {formatRelativeAge(hubLatestUpdatedMs > 0 ? Date.now() - hubLatestUpdatedMs : 0)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: '通道总数', value: String(channels.length), hint: '当前纳入拓扑的通道分支' },
          { label: '会话总量', value: String(topologyStats.totalSessions), hint: 'Hub 下所有关联会话数' },
          { label: '活跃执行中', value: String(topologyStats.activeSessions), hint: '状态为 working 的会话数' },
          {
            label: '高热通道',
            value: `${topologyStats.hotChannels}/${channels.length || 0}`,
            hint: `${topologyStats.warmChannels} 个通道处于温热状态`,
          },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border bg-card/80 px-4 py-3">
            <p className="text-[11px] text-muted-foreground">{item.label}</p>
            <p className="text-xl font-semibold mt-1">{item.value}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{item.hint}</p>
          </div>
        ))}
      </div>

      <div className="flex justify-center">
        {channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">暂无通道会话，连接网关后将显示拓扑</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6">
            {channels.map((ch) => (
              <div key={ch.channelGroup} className="flex flex-col items-center gap-2">
                {(() => {
                  const recentlyChanged = changedChannelGroups.has(ch.channelGroup)
                  const highlighted =
                    highlightedParsed?.agentId === hubAgentId &&
                    highlightedParsed.channelGroup === ch.channelGroup
                  const heatPercent = Math.max(
                    18,
                    Math.min(
                      100,
                      ch.activityLevel === 'hot'
                        ? 100
                        : ch.activityLevel === 'warm'
                          ? 62
                          : 28,
                    ),
                  )
                  const heatLabel =
                    ch.activityLevel === 'hot'
                      ? '高热'
                      : ch.activityLevel === 'warm'
                        ? '温热'
                        : '低活跃'
                  return (
                    <>
                <div className="flex flex-col items-center gap-1 relative">
                  <div className={cn('w-px h-6 bg-border transition-colors', ch.active && 'bg-primary/60')} />
                  {ch.active
                    ? Array.from({ length: ch.activityLevel === 'hot' ? 3 : ch.activityLevel === 'warm' ? 2 : 1 }).map((_, index) => (
                        <div
                          key={`${ch.channelGroup}-flow-${index}`}
                          className="topology-flow-dot"
                          style={{ animationDelay: `${index * 0.45}s` }}
                        />
                      ))
                    : null}
                  <ArrowRight className={cn('w-3 h-3 rotate-90 transition-colors', ch.active ? 'text-primary' : 'text-muted-foreground')} />
                </div>

                <div className="text-[10px] text-muted-foreground text-center max-w-28 leading-tight">
                  {ch.channelLabel}
                  <span className="flex items-center justify-center gap-0.5 mt-0.5">
                    <MessageSquare className="w-2.5 h-2.5" />
                    {ch.sessionCount} 路会话
                  </span>
                </div>

                <div
                  className={cn(
                    'px-4 py-2.5 rounded-lg border-2 bg-card text-center min-w-24 relative overflow-hidden transition-all',
                    statusBorders[ch.status],
                    ch.active && 'topology-node-active',
                    recentlyChanged && 'ring-2 ring-primary/30',
                    highlighted && 'ring-2 ring-amber-400 border-amber-400/70',
                  )}
                >
                  {ch.active && <div className="topology-scan-line" />}
                  <div className="flex items-center justify-center gap-2">
                    <div className={cn('w-2 h-2 rounded-full', statusColors[ch.status], ch.active && 'topology-dot-pulse')} />
                    <p className="text-xs font-semibold leading-tight">{ch.channelLabel}</p>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1 font-mono truncate max-w-[7rem]">
                    {ch.channelGroup}
                  </p>
                  <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full topology-channel-bar',
                        ch.activityLevel === 'hot'
                          ? 'bg-emerald-500'
                          : ch.activityLevel === 'warm'
                            ? 'bg-amber-500'
                            : 'bg-slate-400',
                      )}
                      style={{ width: `${heatPercent}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-center gap-1 flex-wrap">
                    <Badge variant="secondary" className="text-[10px]">
                      {heatLabel}
                    </Badge>
                    {ch.activeSessionCount > 0 ? (
                      <Badge variant="success" className="text-[10px]">
                        执行中 {ch.activeSessionCount}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-[10px] mt-1 text-muted-foreground">
                    {highlighted ? '任务定位' : recentlyChanged ? '刚更新' : ch.active ? '活跃链路' : '静止链路'}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    最近刷新 {formatRelativeAge(ch.recencyMs)}
                  </p>
                </div>
                    </>
                  )
                })()}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-center">
        <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-muted-foreground">
          {(Object.keys(statusColors) as SessionUiStatus[]).map((status) => (
            <span key={status} className="flex items-center gap-1">
              <span className={cn('w-2 h-2 rounded-full', statusColors[status])} />
              {statusLabels[status]}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-primary topology-dot-pulse" />
            近 10 分钟活跃
          </span>
        </div>
      </div>
    </div>
  )
}

function MessagesPanel({
  sessions,
  initialSelectedKey,
  inferredHandoffs,
  agentNameById,
  onFocusSession,
}: {
  sessions: SessionRow[]
  initialSelectedKey?: string
  inferredHandoffs: InferredHandoff[]
  agentNameById: Record<string, string>
  onFocusSession: (sessionKey: string) => void
}) {
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [lines, setLines] = useState<ChatLine[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (initialSelectedKey && sessions.some((s) => s.key === initialSelectedKey)) {
      setSelectedKey(initialSelectedKey)
      return
    }
    if (sessions.length && !selectedKey) {
      setSelectedKey(sessions[0].key)
    }
  }, [initialSelectedKey, sessions, selectedKey])

  useEffect(() => {
    if (!selectedKey) {
      setLines([])
      setFailed(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setFailed(false)
    api
      .rpc('chat.history', { sessionKey: selectedKey, limit: 20 })
      .then((res) => {
        if (cancelled) return
        const list = normalizeChatHistoryRpc(res)
        setLines(list)
        if (!res || typeof res !== 'object' || (res as { ok?: boolean }).ok === false) {
          setFailed(true)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true)
          setLines([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedKey])

  const empty = !loading && (failed || lines.length === 0)
  const relatedHandoffs = useMemo(
    () =>
      inferredHandoffs.filter((handoff) => handoff.fromKey === selectedKey || handoff.toKey === selectedKey),
    [inferredHandoffs, selectedKey],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <label className="text-xs text-muted-foreground shrink-0">选择会话</label>
        <select
          className="h-9 px-3 rounded-md border bg-background text-sm outline-none w-full max-w-md focus:ring-2 focus:ring-primary/50"
          value={selectedKey}
          onChange={(e) => setSelectedKey(e.target.value)}
        >
          {sessions.map((s) => (
            <option key={s.key} value={s.key}>
              {(s.label ?? s.displayName ?? s.key).slice(0, 80)}
            </option>
          ))}
        </select>
      </div>

      {selectedKey && relatedHandoffs.length > 0 ? (
        <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-3 space-y-3">
          <div>
            <p className="text-sm font-medium">与当前会话相关的交接推断</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              下面是与当前会话时间最接近、且已推断出任务交接关系的上下游会话。
            </p>
          </div>
          {relatedHandoffs.map((handoff) => {
            const isReceiver = handoff.toKey === selectedKey
            const peerKey = isReceiver ? handoff.fromKey : handoff.toKey
            const peerAgentId = isReceiver ? handoff.fromAgentId : handoff.toAgentId
            return (
              <div key={`${handoff.fromKey}->${handoff.toKey}`} className="rounded-lg border bg-background/80 px-3 py-3">
                <div className="flex items-center gap-2 flex-wrap text-sm">
                  <Badge variant="success" className="text-[10px]">
                    {isReceiver ? '当前会话为接手方' : '当前会话为移交前'}
                  </Badge>
                  <span className="font-medium">
                    {agentNameById[handoff.fromAgentId] ?? handoff.fromAgentId}
                  </span>
                  <span className="text-muted-foreground">{' -> '}</span>
                  <span className="font-medium">
                    {agentNameById[handoff.toAgentId] ?? handoff.toAgentId}
                  </span>
                  <Badge variant="warning" className="text-[10px]">
                    {formatDeltaMs(handoff.deltaMs)}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <Badge variant="warning" className="text-[10px]">
                    {handoff.fromChannelLabel}
                    {' -> '}
                    {handoff.toChannelLabel}
                  </Badge>
                  <Badge variant="warning" className="text-[10px]">
                    对端：{agentNameById[peerAgentId] ?? peerAgentId}
                  </Badge>
                </div>
                <div className="mt-3">
                  <Button size="sm" variant="outline" onClick={() => onFocusSession(peerKey)}>
                    查看关联会话
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      ) : null}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          加载消息…
        </div>
      )}

      {empty && (
        <div className="rounded-lg border border-dashed bg-muted/30 py-12 text-center text-sm text-muted-foreground">
          暂无消息记录
        </div>
      )}

      {!loading && !empty && (
        <div className="space-y-3">
          {lines.map((msg) => {
            const roleLower = msg.role.toLowerCase()
            const isUser = roleLower === 'user' || roleLower === 'human'
            return (
              <div key={msg.id} className={cn('flex gap-3', isUser ? 'flex-row' : 'flex-row-reverse')}>
                <div
                  className={cn(
                    'w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0',
                    isUser ? 'bg-primary/20 text-primary' : 'bg-secondary text-secondary-foreground',
                  )}
                >
                  {msg.role.slice(0, 1).toUpperCase()}
                </div>
                <div className={cn('max-w-[70%] space-y-1', isUser ? '' : 'items-end')}>
                  <div className={cn('flex items-center gap-2 text-[11px] flex-wrap', !isUser && 'flex-row-reverse')}>
                    <span className="font-medium">{msg.role}</span>
                    {msg.time ? (
                      <>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground">{msg.time}</span>
                      </>
                    ) : null}
                  </div>
                  <div
                    className={cn(
                      'p-3 rounded-lg text-sm whitespace-pre-wrap break-words',
                      isUser ? 'bg-primary/10 rounded-tl-none' : 'bg-muted rounded-tr-none',
                    )}
                  >
                    {msg.content || '（空消息）'}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function HandoffTimeline({
  sessions,
  recentlyChangedKeys,
  recentChangeReasons,
  inferredHandoffs,
  agentNameById,
  onFocusSession,
  highlightedSessionKey,
}: {
  sessions: SessionRow[]
  recentlyChangedKeys: string[]
  recentChangeReasons: Record<string, string[]>
  inferredHandoffs: InferredHandoff[]
  agentNameById: Record<string, string>
  onFocusSession: (sessionKey: string) => void
  highlightedSessionKey?: string
}) {
  const changedKeySet = useMemo(() => new Set(recentlyChangedKeys), [recentlyChangedKeys])
  const sorted = useMemo(
    () => [...sessions].sort((a, b) => getUpdatedMs(b) - getUpdatedMs(a)),
    [sessions],
  )

  if (sorted.length === 0) {
    return <p className="text-sm text-muted-foreground py-4">暂无会话活动</p>
  }

  return (
    <div className="space-y-4">
      {inferredHandoffs.length > 0 ? (
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 space-y-3">
          <div>
            <p className="text-sm font-medium">最近可能的任务交接</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              基于会话更新时间、Agent 切换和通道变化做出的推断，用于辅助判断近期协作流向。
            </p>
          </div>
          <div className="space-y-2">
            {inferredHandoffs.map((handoff) => {
              const highlighted = handoff.fromKey === highlightedSessionKey || handoff.toKey === highlightedSessionKey
              return (
                <div
                  key={`${handoff.fromKey}->${handoff.toKey}`}
                  className={cn(
                    'rounded-lg border bg-background/80 px-3 py-3',
                    highlighted && 'ring-2 ring-amber-400 border-amber-400/70',
                  )}
                >
                  <div className="flex items-center gap-2 flex-wrap text-sm">
                    <span className="font-medium">{agentNameById[handoff.fromAgentId] ?? handoff.fromAgentId}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="font-medium">{agentNameById[handoff.toAgentId] ?? handoff.toAgentId}</span>
                    <Badge variant="success" className="text-[10px]">
                      {formatDeltaMs(handoff.deltaMs)}
                    </Badge>
                    {highlighted ? (
                      <Badge variant="warning" className="text-[10px]">
                        任务定位
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <Badge variant="warning" className="text-[10px]">
                      Agent 切换
                    </Badge>
                    <Badge variant="warning" className="text-[10px]">
                      {handoff.fromChannelLabel}
                      {' -> '}
                      {handoff.toChannelLabel}
                    </Badge>
                    <Badge variant="warning" className="text-[10px]">
                      {new Date(handoff.changedAtMs).toLocaleTimeString()}
                    </Badge>
                  </div>
                  <div className="flex gap-2 mt-3 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => onFocusSession(handoff.toKey)}>
                      查看接手会话
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onFocusSession(handoff.fromKey)}>
                      查看移交前会话
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
      {sorted.map((item, i) => {
        const parsed = parseSessionKey(item.key)
        const name = item.label ?? item.displayName ?? item.key
        const channel = parsed?.channelLabel ?? item.kind ?? '—'
        const status = item.status ?? '—'
        const model = item.model ?? '—'
        const recentlyChanged = changedKeySet.has(item.key)
        const highlighted = item.key === highlightedSessionKey
        const changeReasons = recentChangeReasons[item.key] ?? []
        const runtime =
          typeof item.runtimeMs === 'number' ? `${item.runtimeMs} ms` : '—'

        return (
          <div key={item.key} className="flex items-start gap-4">
            <div className="w-36 sm:w-44 text-right text-xs text-muted-foreground shrink-0 pt-0.5">
              {formatSessionTime(item)}
            </div>
            <div className="relative pt-1">
              <div className="w-3 h-3 rounded-full border-2 border-primary bg-background z-10 relative" />
              {i < sorted.length - 1 && (
                <div className="absolute top-3 left-1.5 w-px h-full min-h-[2rem] bg-border -translate-x-1/2" />
              )}
            </div>
            <div
              className={cn(
                'flex-1 p-3 rounded-lg border bg-card min-w-0',
                recentlyChanged && 'ring-2 ring-primary/20 border-primary/40',
                highlighted && 'ring-2 ring-amber-400 border-amber-400/70',
              )}
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium truncate">{name}</span>
                <Badge variant="secondary" className="text-[10px] shrink-0">
                  {status}
                </Badge>
                {recentlyChanged ? (
                  <Badge variant="success" className="text-[10px] shrink-0">
                    刚更新
                  </Badge>
                ) : null}
                {highlighted ? (
                  <Badge variant="warning" className="text-[10px] shrink-0">
                    任务定位
                  </Badge>
                ) : null}
              </div>
              {changeReasons.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {changeReasons.map((reason) => (
                    <Badge key={reason} variant="warning" className="text-[10px]">
                      {reason}
                    </Badge>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground mt-2">
                <span>
                  通道 <span className="text-foreground">{channel}</span>
                </span>
                <span>
                  模型 <span className="text-foreground font-mono">{model}</span>
                </span>
                <span>
                  耗时 <span className="text-foreground font-mono">{runtime}</span>
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground font-mono mt-2 truncate" title={item.key}>
                {item.key}
              </p>
              <div className="mt-3">
                <Button size="sm" variant="outline" onClick={() => onFocusSession(item.key)}>
                  查看该会话消息
                </Button>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function CollaborationTimeline({
  sessions,
  inferredHandoffs,
  recentGatewayEvents,
  recentChangeReasons,
  agentNameById,
  onFocusSession,
  highlightedSessionKey,
}: {
  sessions: SessionRow[]
  inferredHandoffs: InferredHandoff[]
  recentGatewayEvents: GatewayEventTrace[]
  recentChangeReasons: Record<string, string[]>
  agentNameById: Record<string, string>
  onFocusSession: (sessionKey: string) => void
  highlightedSessionKey?: string
}) {
  const items = useMemo<CollaborationTimelineItem[]>(() => {
    const sessionItems = sessions
      .filter((item) => getUpdatedMs(item) > 0)
      .map((item) => {
        const parsed = parseSessionKey(item.key)
        const reasons = recentChangeReasons[item.key] ?? []
        const status = item.status ?? 'unknown'
        const channel = parsed?.channelLabel ?? item.kind ?? '未知通道'
        const model = item.model ?? '—'
        return {
          id: `session-${item.key}`,
          kind: 'session' as const,
          changedAtMs: getUpdatedMs(item),
          title: sessionTitle(item),
          summary:
            reasons.length > 0
              ? reasons.join(' · ')
              : `状态 ${status} · 通道 ${channel} · 模型 ${model}`,
          sessionKey: item.key,
          badges: [status, channel],
        }
      })

    const handoffItems = inferredHandoffs.map((item) => ({
      id: `handoff-${item.fromKey}-${item.toKey}`,
      kind: 'handoff' as const,
      changedAtMs: item.changedAtMs,
      title: `${agentNameById[item.fromAgentId] ?? item.fromAgentId} -> ${agentNameById[item.toAgentId] ?? item.toAgentId}`,
      summary: `根据最近更新时间接近、Agent 切换${item.fromChannelLabel !== item.toChannelLabel ? '与通道变化' : ''}，推断发生任务交接`,
      relatedSessionKeys: [item.fromKey, item.toKey],
      badges: [formatDeltaMs(item.deltaMs), `${item.fromChannelLabel} -> ${item.toChannelLabel}`],
    }))

    const eventItems = recentGatewayEvents.map((item) => ({
      id: `event-${item.id}`,
      kind: 'event' as const,
      changedAtMs: item.changedAtMs,
      title: item.event,
      summary: item.summary,
      sourceLabel: item.source === 'panel' ? 'panel' : 'gateway',
      badges: [item.source === 'panel' ? '面板事件' : '网关事件'],
    }))

    return [...sessionItems, ...handoffItems, ...eventItems]
      .sort((a, b) => b.changedAtMs - a.changedAtMs)
      .slice(0, 40)
  }, [agentNameById, inferredHandoffs, recentChangeReasons, recentGatewayEvents, sessions])

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground py-4">暂无可展示的协作时间线</p>
  }

  return (
    <div className="space-y-4">
      {items.map((item, index) => {
        const highlighted =
          item.sessionKey === highlightedSessionKey ||
          item.relatedSessionKeys?.includes(highlightedSessionKey ?? '') === true
        return (
          <div key={item.id} className="flex items-start gap-4">
            <div className="w-36 sm:w-44 text-right text-xs text-muted-foreground shrink-0 pt-0.5">
              {new Date(item.changedAtMs).toLocaleString()}
            </div>
            <div className="relative pt-1">
              <div
                className={cn(
                  'w-3 h-3 rounded-full border-2 bg-background z-10 relative',
                  item.kind === 'handoff'
                    ? 'border-violet-500'
                    : item.kind === 'event'
                      ? 'border-amber-500'
                      : 'border-primary',
                )}
              />
              {index < items.length - 1 && (
                <div className="absolute top-3 left-1.5 w-px h-full min-h-[2rem] bg-border -translate-x-1/2" />
              )}
            </div>
            <div
              className={cn(
                'flex-1 rounded-lg border bg-card p-3 min-w-0',
                highlighted && 'ring-2 ring-amber-400 border-amber-400/70',
              )}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium break-all">{item.title}</span>
                <Badge
                  variant={
                    item.kind === 'handoff'
                      ? 'warning'
                      : item.kind === 'event'
                        ? 'secondary'
                        : 'success'
                  }
                  className="text-[10px]"
                >
                  {item.kind === 'handoff' ? '交接' : item.kind === 'event' ? (item.sourceLabel ?? '事件') : '会话'}
                </Badge>
                {highlighted ? (
                  <Badge variant="warning" className="text-[10px]">
                    任务定位
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground mt-2">{item.summary}</p>
              {item.badges.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {item.badges.map((badge) => (
                    <Badge key={`${item.id}-${badge}`} variant="outline" className="text-[10px]">
                      {badge}
                    </Badge>
                  ))}
                </div>
              ) : null}
              {item.sessionKey ? (
                <div className="mt-3">
                  <Button size="sm" variant="outline" onClick={() => onFocusSession(item.sessionKey!)}>
                    查看该会话消息
                  </Button>
                </div>
              ) : null}
              {item.relatedSessionKeys && item.relatedSessionKeys.length > 0 ? (
                <div className="mt-3 flex gap-2 flex-wrap">
                  {item.relatedSessionKeys.map((key, i) => (
                    <Button key={`${item.id}-${key}`} size="sm" variant={i === 0 ? 'ghost' : 'outline'} onClick={() => onFocusSession(key)}>
                      {i === 0 ? '查看上游会话' : '查看下游会话'}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function inferDecisionExplanations(
  sessions: SessionRow[],
  inferredHandoffs: InferredHandoff[],
  recentChangeReasons: Record<string, string[]>,
  agentNameById: Record<string, string>,
): DecisionExplanation[] {
  const sessionMap = new Map(sessions.map((item) => [item.key, item]))
  return inferredHandoffs.map((handoff) => {
    const fromSession = sessionMap.get(handoff.fromKey)
    const toSession = sessionMap.get(handoff.toKey)
    const reasons: string[] = []

    if (handoff.fromAgentId === 'main' && handoff.toAgentId !== 'main') {
      reasons.push('主 Agent 之后出现了新的子代理会话，符合“主 Agent 向子代理分派执行”的特征。')
    } else if (handoff.toAgentId === 'main' && handoff.fromAgentId !== 'main') {
      reasons.push('子代理处理后会话重新回到主 Agent，更像是结果汇总或二次决策。')
    } else {
      reasons.push('相邻时间窗口内发生了 Agent 切换，说明任务责任可能在不同执行者之间转移。')
    }

    if (handoff.fromChannelLabel !== handoff.toChannelLabel) {
      reasons.push(`通道从“${handoff.fromChannelLabel}”切到“${handoff.toChannelLabel}”，说明任务形态或处理上下文发生了变化。`)
    } else {
      reasons.push(`前后会话仍处于“${handoff.toChannelLabel}”链路，更像是同一任务在不同 Agent 之间继续推进。`)
    }

    if (handoff.deltaMs <= 30 * 1000) {
      reasons.push('两次会话更新时间非常接近，交接发生在半分钟内，时序关联较强。')
    } else if (handoff.deltaMs <= 2 * 60 * 1000) {
      reasons.push('前后会话在较短时间内连续更新，存在明显的先后承接关系。')
    }

    const toReasons = recentChangeReasons[handoff.toKey] ?? []
    const fromReasons = recentChangeReasons[handoff.fromKey] ?? []
    if (toReasons.some((item) => item.includes('消息 +'))) {
      reasons.push('接手会话在交接后继续新增消息，说明新的 Agent 已开始响应或推进。')
    }
    if (toReasons.some((item) => item.includes('Token +'))) {
      reasons.push('接手会话继续消耗 Token，说明后续推理/执行主要发生在接手方。')
    }
    if (fromReasons.some((item) => item.includes('状态'))) {
      reasons.push('移交前会话状态发生变化，可能意味着上一执行阶段已结束或转入等待。')
    }

    const fromMessages = fromSession ? sessionMessageCount(fromSession) : 0
    const toMessages = toSession ? sessionMessageCount(toSession) : 0
    if (toMessages > 0 && toMessages >= fromMessages) {
      reasons.push('接手会话已积累与上游相当或更多的消息量，符合任务继续扩展的特征。')
    }

    const fromTokens = typeof fromSession?.totalTokens === 'number' ? fromSession.totalTokens : 0
    const toTokens = typeof toSession?.totalTokens === 'number' ? toSession.totalTokens : 0
    if (toTokens > fromTokens) {
      reasons.push('接手会话的累计 Token 已超过上游，说明处理重心更偏向接手方。')
    }

    const confidence: DecisionExplanation['confidence'] =
      reasons.length >= 6 ? 'high' : reasons.length >= 4 ? 'medium' : 'low'

    return {
      id: `${handoff.fromKey}->${handoff.toKey}`,
      title: `${agentNameById[handoff.fromAgentId] ?? handoff.fromAgentId} -> ${agentNameById[handoff.toAgentId] ?? handoff.toAgentId}`,
      summary:
        handoff.toAgentId === 'main'
          ? '更像是子代理把阶段性结果回收给主 Agent 进行汇总或下一步决策。'
          : handoff.fromAgentId === 'main'
            ? '更像是主 Agent 根据当前上下文，把任务拆分并分派给更合适的执行者。'
            : '更像是任务在不同执行角色之间继续流转，以完成下一个子步骤。',
      confidence,
      reasons: reasons.slice(0, 5),
      fromKey: handoff.fromKey,
      toKey: handoff.toKey,
    }
  })
}

function DecisionInsightsCard({
  explanations,
  onFocusSession,
  highlightedSessionKey,
}: {
  explanations: DecisionExplanation[]
  onFocusSession: (sessionKey: string) => void
  highlightedSessionKey?: string
}) {
  if (explanations.length === 0) {
    return (
      <div className="rounded-lg border border-dashed bg-muted/30 py-8 text-center text-sm text-muted-foreground">
        暂无足够的交接样本来推断分工决策
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {explanations.map((item) => {
        const highlighted = item.fromKey === highlightedSessionKey || item.toKey === highlightedSessionKey
        return (
          <div
            key={item.id}
            className={cn(
              'rounded-lg border bg-card px-4 py-4',
              highlighted && 'ring-2 ring-amber-400 border-amber-400/70',
            )}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <Lightbulb className="w-4 h-4 text-amber-500" />
              <p className="text-sm font-medium">{item.title}</p>
              <Badge
                variant={
                  item.confidence === 'high'
                    ? 'success'
                    : item.confidence === 'medium'
                      ? 'warning'
                      : 'secondary'
                }
                className="text-[10px]"
              >
                {item.confidence === 'high' ? '高置信度' : item.confidence === 'medium' ? '中置信度' : '低置信度'}
              </Badge>
              {highlighted ? (
                <Badge variant="warning" className="text-[10px]">
                  任务定位
                </Badge>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground mt-2">{item.summary}</p>
            <div className="space-y-1.5 mt-3">
              {item.reasons.map((reason) => (
                <p key={`${item.id}-${reason}`} className="text-[12px] text-muted-foreground">
                  - {reason}
                </p>
              ))}
            </div>
            <div className="flex gap-2 mt-3 flex-wrap">
              <Button size="sm" variant="ghost" onClick={() => onFocusSession(item.fromKey)}>
                查看上游会话
              </Button>
              <Button size="sm" variant="outline" onClick={() => onFocusSession(item.toKey)}>
                查看接手会话
              </Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default function Collaboration() {
  const [searchParams, setSearchParams] = useSearchParams()
  const agents = useGatewayStore((s) => s.agents)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [recentlyChangedKeys, setRecentlyChangedKeys] = useState<string[]>([])
  const [recentChangeReasons, setRecentChangeReasons] = useState<Record<string, string[]>>({})
  const [recentGatewayEvents, setRecentGatewayEvents] = useState<GatewayEventTrace[]>([])
  const [lastRefreshSource, setLastRefreshSource] = useState<'initial' | 'poll' | 'event' | 'panel'>('initial')
  const initialTab = searchParams.get('tab')
  const initialSessionKey = searchParams.get('sessionKey') ?? ''
  const highlightedSessionKey = searchParams.get('highlightSession') ?? ''
  const [activeTab, setActiveTab] = useState<'topology' | 'messages' | 'handoff' | 'timeline'>(
    initialTab === 'messages' || initialTab === 'handoff' || initialTab === 'timeline' ? initialTab : 'topology',
  )

  useEffect(() => {
    const nextTab = searchParams.get('tab')
    if (nextTab === 'messages' || nextTab === 'handoff' || nextTab === 'topology' || nextTab === 'timeline') {
      setActiveTab(nextTab)
    }
  }, [searchParams])

  const sessionsRef = useRef<SessionRow[]>([])
  const recentChangesTimerRef = useRef<number | null>(null)

  const applySessions = useCallback((nextSessions: SessionRow[], source: 'initial' | 'poll' | 'event' | 'panel') => {
    const changedInfos = diffSessionChanges(sessionsRef.current, nextSessions)
    const changedKeys = changedInfos.map((item) => item.key)
    sessionsRef.current = nextSessions
    setSessions(nextSessions)
    setLastRefreshSource(source)
    if (changedKeys.length > 0) {
      setRecentlyChangedKeys(changedKeys)
      setRecentChangeReasons(
        Object.fromEntries(changedInfos.map((item) => [item.key, item.reasons])),
      )
      if (recentChangesTimerRef.current != null) window.clearTimeout(recentChangesTimerRef.current)
      recentChangesTimerRef.current = window.setTimeout(() => {
        setRecentlyChangedKeys([])
        setRecentChangeReasons({})
        recentChangesTimerRef.current = null
      }, RECENT_CHANGE_MS)
    }
  }, [])

  const loadSessions = useCallback(async (firstLoad = false) => {
    if (firstLoad) setLoading(true)
    setFetchError(null)
    try {
      const raw = await api.sessions()
      applySessions(normalizeSessionsPayload(raw), firstLoad ? 'initial' : 'poll')
    } catch (e: any) {
      setFetchError(e?.message ?? '加载失败')
      const snap = useGatewayStore.getState().sessions
      const fallback = normalizeSessionsPayload({ data: { sessions: snap } })
      if (fallback.length) applySessions(fallback, firstLoad ? 'initial' : 'poll')
    } finally {
      if (firstLoad) setLoading(false)
    }
  }, [applySessions])

  useEffect(() => {
    let stopped = false
    void loadSessions(true)
    const timer = window.setInterval(() => {
      if (!stopped) void loadSessions(false)
    }, 8000)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [loadSessions])

  useEffect(() => {
    let refreshTimer: number | null = null
    const scheduleRefresh = () => {
      if (refreshTimer != null) window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        void loadSessions(false)
      }, 300)
    }

    const offGatewayEvent = wsClient.on('gateway-event', (msg: any) => {
      setRecentGatewayEvents((prev) => [
        {
          id: `${msg?.event ?? 'event'}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          event: String(msg?.event ?? 'unknown'),
          source: 'gateway' as const,
          summary: summarizeGatewayEvent(msg),
          changedAtMs: Date.now(),
        },
        ...prev,
      ].slice(0, 6))
      if (msg?.event !== 'health') return
      const snapshotSessions = useGatewayStore.getState().sessions
      const fallback = normalizeSessionsPayload({ data: { sessions: snapshotSessions } })
      if (fallback.length > 0) applySessions(fallback, 'event')
      scheduleRefresh()
    })

    const offPanelEvent = wsClient.on('panel-event', (msg: any) => {
      setRecentGatewayEvents((prev) => [
        {
          id: `panel-${msg?.event ?? 'event'}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          event: String(msg?.event ?? 'unknown'),
          source: 'panel' as const,
          summary: summarizePanelEvent(msg),
          changedAtMs: Date.now(),
        },
        ...prev,
      ].slice(0, 6))
      const snapshotSessions = useGatewayStore.getState().sessions
      const fallback = normalizeSessionsPayload({ data: { sessions: snapshotSessions } })
      if (fallback.length > 0) applySessions(fallback, 'panel')
      scheduleRefresh()
    })

    const offConnectionState = wsClient.on('connection-state', (msg: any) => {
      if (msg?.connected) scheduleRefresh()
    })

    return () => {
      offGatewayEvent()
      offPanelEvent()
      offConnectionState()
      if (refreshTimer != null) window.clearTimeout(refreshTimer)
      if (recentChangesTimerRef.current != null) window.clearTimeout(recentChangesTimerRef.current)
    }
  }, [applySessions, loadSessions])

  const hubAgentId = useMemo(() => primaryAgentId(sessions), [sessions])
  const hubDisplayName = useMemo(() => {
    const a = agents.find(
      (x: { id?: string; agentId?: string; name?: string; displayName?: string }) =>
        x.id === hubAgentId || x.agentId === hubAgentId,
    )
    if (a && typeof a === 'object') {
      const o = a as { name?: string; displayName?: string }
      return o.displayName ?? o.name ?? hubAgentId
    }
    return hubAgentId
  }, [agents, hubAgentId])
  const agentNameById = useMemo(() => {
    const map: Record<string, string> = {}
    for (const agent of agents as Array<{ id?: string; agentId?: string; name?: string; displayName?: string }>) {
      const id = agent.id ?? agent.agentId
      if (!id) continue
      map[id] = agent.displayName ?? agent.name ?? id
    }
    return map
  }, [agents])

  const uniqueChannelCount = useMemo(() => {
    const set = new Set<string>()
    for (const s of sessions) {
      const p = parseSessionKey(s.key)
      if (p && p.agentId === hubAgentId) set.add(p.channelGroup)
    }
    return set.size
  }, [sessions, hubAgentId])

  const totalMessagesAgg = useMemo(() => aggregateTotalMessages(sessions), [sessions])
  const inferredHandoffs = useMemo(() => inferHandoffs(sessions), [sessions])
  const decisionExplanations = useMemo(
    () => inferDecisionExplanations(sessions, inferredHandoffs, recentChangeReasons, agentNameById).slice(0, 6),
    [agentNameById, inferredHandoffs, recentChangeReasons, sessions],
  )
  const recentChangeSessions = useMemo(
    () =>
      sessions
        .filter((session) => recentlyChangedKeys.includes(session.key))
        .sort((a, b) => getUpdatedMs(b) - getUpdatedMs(a))
        .slice(0, 5),
    [recentlyChangedKeys, sessions],
  )
  const focusSession = useCallback((sessionKey: string) => {
    setActiveTab('messages')
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', 'messages')
    nextParams.set('sessionKey', sessionKey)
    setSearchParams(nextParams, { replace: true })
  }, [searchParams, setSearchParams])

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">协作追踪</h1>
          <p className="text-sm text-muted-foreground mt-1">
            查看代理之间的任务传递、协作对话和分工决策
          </p>
          <p className="text-[11px] text-muted-foreground mt-2">
            本页主要展示 Gateway / 面板事件驱动的会话与协作轨迹；若你是从人工介入入口跳转而来，请注意介入审批状态仍以任务看板本地草稿为准。
          </p>
        </div>
        <Badge variant="secondary" className="text-[10px] max-w-full whitespace-normal text-center sm:text-left">
          {lastRefreshSource === 'event'
            ? '最近一次来自网关事件刷新'
            : lastRefreshSource === 'panel'
              ? '最近一次来自面板事件刷新'
              : lastRefreshSource === 'poll'
                ? '最近一次来自轮询刷新'
                : '初始化加载'}
        </Badge>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          正在加载会话数据…
        </div>
      )}

      {fetchError && (
        <p className="text-sm text-amber-600 dark:text-amber-500">
          会话接口异常：{fetchError}
          {sessions.length ? '（已尝试使用本地缓存）' : ''}
        </p>
      )}

      {highlightedSessionKey ? (
        <div className="rounded-lg border border-dashed bg-amber-500/5 px-3 py-2 text-[11px] text-muted-foreground">
          当前已按会话高亮定位：`{highlightedSessionKey}`。该高亮仅用于快速回看协作链路与消息上下文，不表示 Gateway 内存在原生人工介入审批状态。
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Users className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">{loading ? '—' : sessions.length}</p>
              <p className="text-xs text-muted-foreground">会话总数</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center">
              <GitFork className="w-5 h-5 text-violet-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{loading ? '—' : uniqueChannelCount}</p>
              <p className="text-xs text-muted-foreground">独立通道数</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/10 flex items-center justify-center">
              <MessageSquare className="w-5 h-5 text-amber-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{loading ? '—' : totalMessagesAgg}</p>
              <p className="text-xs text-muted-foreground">消息条数（会话上的 message 相关字段）</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {recentChangeSessions.length > 0 ? (
        <Card className="border-primary/20 bg-primary/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">最近事件变化</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {recentChangeSessions.map((session) => (
              <div
                key={session.key}
                className={cn(
                  'rounded-lg border bg-background/80 px-3 py-3',
                  session.key === highlightedSessionKey && 'ring-2 ring-amber-400 border-amber-400/70',
                )}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-sm font-medium">{sessionTitle(session)}</p>
                    <p className="text-[11px] text-muted-foreground font-mono mt-1">{session.key}</p>
                  </div>
                  <Badge variant="success" className="text-[10px]">
                    {lastRefreshSource === 'event'
                      ? '网关事件触发'
                      : lastRefreshSource === 'panel'
                        ? '面板事件触发'
                        : '检测到变化'}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {(recentChangeReasons[session.key] ?? ['会话刷新']).map((reason) => (
                    <Badge key={`${session.key}-${reason}`} variant="warning" className="text-[10px]">
                      {reason}
                    </Badge>
                  ))}
                  {session.key === highlightedSessionKey ? (
                    <Badge variant="warning" className="text-[10px]">
                      任务定位
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-3">
                  <Button size="sm" variant="outline" onClick={() => focusSession(session.key)}>
                    查看该会话消息
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {recentGatewayEvents.length > 0 ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">最近网关事件来源</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {recentGatewayEvents.map((item) => (
              <div key={item.id} className="rounded-lg border px-3 py-3 bg-card">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant={item.source === 'panel' ? 'warning' : 'secondary'}
                    className="text-[10px]"
                  >
                    {item.source === 'panel' ? 'panel' : 'gateway'}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px]">
                    {item.event}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {new Date(item.changedAtMs).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-sm mt-2">{item.summary}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          const nextTab = value as 'topology' | 'messages' | 'handoff' | 'timeline'
          setActiveTab(nextTab)
          const nextParams = new URLSearchParams(searchParams)
          nextParams.set('tab', nextTab)
          setSearchParams(nextParams, { replace: true })
        }}
        className="space-y-4"
      >
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="topology">协作拓扑</TabsTrigger>
          <TabsTrigger value="messages">消息记录</TabsTrigger>
          <TabsTrigger value="handoff">任务交接链</TabsTrigger>
          <TabsTrigger value="timeline">时间线视图</TabsTrigger>
        </TabsList>

        <TabsContent value="topology">
          <Card>
            <CardHeader className="pb-0">
              <CardTitle className="text-base">代理协作拓扑图</CardTitle>
            </CardHeader>
            <CardContent>
              <TopologyView
                sessions={sessions}
                hubAgentId={hubAgentId}
                hubDisplayName={hubDisplayName}
                recentlyChangedKeys={recentlyChangedKeys}
                highlightedSessionKey={highlightedSessionKey}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="messages">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">会话消息时间线</CardTitle>
            </CardHeader>
            <CardContent>
              {sessions.length === 0 && !loading ? (
                <p className="text-sm text-muted-foreground">暂无会话可选</p>
              ) : (
                <MessagesPanel
                  sessions={sessions}
                  initialSelectedKey={initialSessionKey}
                  inferredHandoffs={inferredHandoffs}
                  agentNameById={agentNameById}
                  onFocusSession={focusSession}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="handoff">
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Lightbulb className="w-4 h-4" />
                  分工决策解释
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DecisionInsightsCard
                  explanations={decisionExplanations}
                  onFocusSession={focusSession}
                  highlightedSessionKey={highlightedSessionKey}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  会话活动时间线（按更新时间）
                </CardTitle>
              </CardHeader>
              <CardContent>
                <HandoffTimeline
                  sessions={sessions}
                  recentlyChangedKeys={recentlyChangedKeys}
                  recentChangeReasons={recentChangeReasons}
                  inferredHandoffs={inferredHandoffs}
                  agentNameById={agentNameById}
                  onFocusSession={focusSession}
                  highlightedSessionKey={highlightedSessionKey}
                />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="timeline">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Clock className="w-4 h-4" />
                协作全过程时间线
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                此时间线用于回看会话演进、交接推断与事件刷新；若你是从任务看板进入，这里展示的是相关会话轨迹，不直接承载人工介入审批结果。
              </div>
              <CollaborationTimeline
                sessions={sessions}
                inferredHandoffs={inferredHandoffs}
                recentGatewayEvents={recentGatewayEvents}
                recentChangeReasons={recentChangeReasons}
                agentNameById={agentNameById}
                onFocusSession={focusSession}
                highlightedSessionKey={highlightedSessionKey}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
