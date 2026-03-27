import { useState, useEffect, useMemo } from 'react'
import {
  GitFork,
  ArrowRight,
  MessageSquare,
  Clock,
  Bot,
  Users,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useGatewayStore } from '@/stores/gateway'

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

interface TopologyChannelNode {
  channelGroup: string
  channelLabel: string
  sessionCount: number
  status: SessionUiStatus
}

function buildTopologyChannels(sessions: SessionRow[], hubAgentId: string): TopologyChannelNode[] {
  const map = new Map<string, { label: string; count: number; statuses: SessionUiStatus[] }>()

  for (const s of sessions) {
    const p = parseSessionKey(s.key)
    if (!p || p.agentId !== hubAgentId) continue
    const st = mapSessionStatus(s.status)
    const cur = map.get(p.channelGroup)
    if (!cur) {
      map.set(p.channelGroup, { label: p.channelLabel, count: 1, statuses: [st] })
    } else {
      cur.count += 1
      cur.statuses.push(st)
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
    .map(([channelGroup, v]) => ({
      channelGroup,
      channelLabel: v.label,
      sessionCount: v.count,
      status: pickWorst(v.statuses),
    }))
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
}: {
  sessions: SessionRow[]
  hubAgentId: string
  hubDisplayName: string
}) {
  const channels = useMemo(
    () => buildTopologyChannels(sessions, hubAgentId),
    [sessions, hubAgentId],
  )

  const hubSessions = sessions.filter((s) => parseSessionKey(s.key)?.agentId === hubAgentId)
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

  return (
    <div className="space-y-8 py-4">
      <div className="flex justify-center">
        <div
          className={cn(
            'px-5 py-3 rounded-xl border-2 bg-card shadow-lg',
            statusBorders[hubStatus],
          )}
        >
          <div className="flex items-center gap-3">
            <div className={cn('w-3 h-3 rounded-full', statusColors[hubStatus])} />
            <div>
              <p className="font-semibold text-sm flex items-center gap-2">
                <Bot className="w-4 h-4 text-muted-foreground" />
                {hubDisplayName}
              </p>
              <p className="text-[11px] text-muted-foreground">总协调 · {hubAgentId}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex justify-center">
        {channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">暂无通道会话，连接网关后将显示拓扑</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6">
            {channels.map((ch) => (
              <div key={ch.channelGroup} className="flex flex-col items-center gap-2">
                <div className="flex flex-col items-center gap-1">
                  <div className="w-px h-6 bg-border" />
                  <ArrowRight className="w-3 h-3 text-muted-foreground rotate-90" />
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
                    'px-4 py-2.5 rounded-lg border-2 bg-card text-center min-w-24',
                    statusBorders[ch.status],
                  )}
                >
                  <div className="flex items-center justify-center gap-2">
                    <div className={cn('w-2 h-2 rounded-full', statusColors[ch.status])} />
                    <p className="text-xs font-semibold leading-tight">{ch.channelLabel}</p>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1 font-mono truncate max-w-[7rem]">
                    {ch.channelGroup}
                  </p>
                </div>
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
        </div>
      </div>
    </div>
  )
}

function MessagesPanel({ sessions }: { sessions: SessionRow[] }) {
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [lines, setLines] = useState<ChatLine[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (sessions.length && !selectedKey) {
      setSelectedKey(sessions[0].key)
    }
  }, [sessions, selectedKey])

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

function HandoffTimeline({ sessions }: { sessions: SessionRow[] }) {
  const sorted = useMemo(
    () => [...sessions].sort((a, b) => getUpdatedMs(b) - getUpdatedMs(a)),
    [sessions],
  )

  if (sorted.length === 0) {
    return <p className="text-sm text-muted-foreground py-4">暂无会话活动</p>
  }

  return (
    <div className="space-y-4">
      {sorted.map((item, i) => {
        const parsed = parseSessionKey(item.key)
        const name = item.label ?? item.displayName ?? item.key
        const channel = parsed?.channelLabel ?? item.kind ?? '—'
        const status = item.status ?? '—'
        const model = item.model ?? '—'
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
            <div className="flex-1 p-3 rounded-lg border bg-card min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium truncate">{name}</span>
                <Badge variant="secondary" className="text-[10px] shrink-0">
                  {status}
                </Badge>
              </div>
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
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default function Collaboration() {
  const agents = useGatewayStore((s) => s.agents)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setFetchError(null)
    api
      .sessions()
      .then((raw) => {
        if (cancelled) return
        setSessions(normalizeSessionsPayload(raw))
      })
      .catch((e: Error) => {
        if (!cancelled) {
          setFetchError(e.message ?? '加载失败')
          const snap = useGatewayStore.getState().sessions
          const fallback = normalizeSessionsPayload({ data: { sessions: snap } })
          if (fallback.length) setSessions(fallback)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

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

  const uniqueChannelCount = useMemo(() => {
    const set = new Set<string>()
    for (const s of sessions) {
      const p = parseSessionKey(s.key)
      if (p && p.agentId === hubAgentId) set.add(p.channelGroup)
    }
    return set.size
  }, [sessions, hubAgentId])

  const totalMessagesAgg = useMemo(() => aggregateTotalMessages(sessions), [sessions])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">协作追踪</h1>
          <p className="text-sm text-muted-foreground mt-1">
            查看代理之间的任务传递、协作对话和分工决策
          </p>
        </div>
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

      <Tabs defaultValue="topology" className="space-y-4">
        <TabsList>
          <TabsTrigger value="topology">协作拓扑</TabsTrigger>
          <TabsTrigger value="messages">消息记录</TabsTrigger>
          <TabsTrigger value="handoff">任务交接链</TabsTrigger>
        </TabsList>

        <TabsContent value="topology">
          <Card>
            <CardHeader className="pb-0">
              <CardTitle className="text-base">代理协作拓扑图</CardTitle>
            </CardHeader>
            <CardContent>
              <TopologyView sessions={sessions} hubAgentId={hubAgentId} hubDisplayName={hubDisplayName} />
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
                <MessagesPanel sessions={sessions} />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="handoff">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Clock className="w-4 h-4" />
                会话活动时间线（按更新时间）
              </CardTitle>
            </CardHeader>
            <CardContent>
              <HandoffTimeline sessions={sessions} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
