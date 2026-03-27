import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
  Bot, Plus, Clock, Zap, Hand, ArrowRightLeft,
  MoreVertical, Pause, Play, Trash2, Edit, MonitorCog, X, Settings2,
  Brain, Shield, Loader2, RefreshCw, Download, Upload, RotateCcw,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import { useGatewayStore } from '@/stores/gateway'
import { clearLocalDraft, downloadJsonFile, loadLocalDraft, pickJsonFile, saveLocalDraft } from '@/lib/local-draft'

type AgentStatus = 'working' | 'idle' | 'waiting' | 'error' | 'paused'
type TriggerType = 'manual' | 'scheduled' | 'event' | 'delegated'

interface AgentInfo {
  id: string
  name: string
  role: string
  status: AgentStatus
  model: string
  provider: string
  currentTask: string
  triggerType: TriggerType
  tokensToday: number
  costToday: number
  contextUsage: number
  uptime: string
  memoryStatus: string
  sessionCount: number
}

interface GatewaySessionRow {
  key?: string
  displayName?: string
  label?: string
  status?: string
  agentId?: string
  totalTokens?: number
  estimatedCostUsd?: number
  startedAt?: number
  endedAt?: number
  runtimeMs?: number
  updatedAt?: number
}

interface ApiModelRow {
  id: string
  name?: string
  provider?: string
  contextWindow?: number
}

interface ParsedConfigSlice {
  agents?: Record<string, unknown> & {
    defaults?: { model?: { primary?: string; fallbacks?: string[] } }
    list?: Array<{ id?: string; agentId?: string; role?: string; name?: string; label?: string }>
  }
}

const DEFAULT_CONTEXT_TOKENS = 200_000
const AGENTS_DRAFT_KEY = 'openclaw-ui-agent-matrix-draft'

type BoundaryPermission = {
  label: string
  value: string
  enabled: boolean
}

const DEFAULT_BOUNDARIES: BoundaryPermission[] = [
  { label: '文件系统访问', value: '~/project/**', enabled: true },
  { label: '网络访问', value: '允许出站请求', enabled: true },
  { label: '命令执行', value: 'npm, git, node', enabled: true },
  { label: '系统操作', value: '禁止', enabled: false },
  { label: '敏感文件', value: '禁止 .env, credentials', enabled: false },
]

const statusConfig: Record<AgentStatus, { label: string; color: string; dotColor: string }> = {
  working: { label: '工作中', color: 'text-emerald-600 bg-emerald-500/10', dotColor: 'bg-emerald-500' },
  idle: { label: '空闲', color: 'text-gray-500 bg-gray-500/10', dotColor: 'bg-gray-400' },
  waiting: { label: '等待中', color: 'text-amber-600 bg-amber-500/10', dotColor: 'bg-amber-500' },
  error: { label: '异常', color: 'text-rose-600 bg-rose-500/10', dotColor: 'bg-rose-500' },
  paused: { label: '已暂停', color: 'text-blue-600 bg-blue-500/10', dotColor: 'bg-blue-400' },
}

const triggerIcons: Record<TriggerType, { icon: React.ElementType; label: string }> = {
  manual: { icon: Hand, label: '手动触发' },
  scheduled: { icon: Clock, label: '定时触发' },
  event: { icon: Zap, label: '事件触发' },
  delegated: { icon: ArrowRightLeft, label: '父级委派' },
}

function parseSessionKeyAgentId(key: string | undefined): string | undefined {
  if (!key) return undefined
  const parts = key.split(':')
  if (parts[0] !== 'agent' || parts.length < 3) return undefined
  return parts[1]
}

function parseSessionKeyChannelGroup(key: string | undefined): string | undefined {
  if (!key) return undefined
  const parts = key.split(':')
  if (parts[0] !== 'agent' || parts.length < 3) return undefined
  const rest = parts.slice(2)
  if (rest.length === 1 && rest[0] === 'main') return 'heartbeat'
  if (rest[0] === 'cron') return 'cron'
  return rest.join(':') || undefined
}

function resolveSessionAgentId(s: GatewaySessionRow): string | undefined {
  const raw = s.agentId
  if (raw != null && String(raw).trim() !== '') return String(raw)
  return parseSessionKeyAgentId(s.key)
}

function extractSessions(payload: unknown): GatewaySessionRow[] {
  if (!payload || typeof payload !== 'object') return []
  const p = payload as Record<string, unknown>
  const inner =
    p.ok === true && p.data != null && typeof p.data === 'object'
      ? (p.data as Record<string, unknown>)
      : (p as Record<string, unknown>)

  if (Array.isArray(inner)) return inner as GatewaySessionRow[]

  const sess = inner.sessions
  if (Array.isArray(sess)) return sess as GatewaySessionRow[]
  if (sess && typeof sess === 'object' && !Array.isArray(sess)) {
    const o = sess as Record<string, unknown>
    if (Array.isArray(o.recent)) return o.recent as GatewaySessionRow[]
    return Object.values(sess).filter(
      (x): x is GatewaySessionRow =>
        x != null && typeof x === 'object' && ('key' in x || 'sessionId' in x || 'agentId' in x),
    )
  }

  if (Array.isArray(inner.recent)) return inner.recent as GatewaySessionRow[]

  return []
}

function splitPrimaryModel(primary: string): { provider: string; model: string } {
  const p = (primary ?? '').trim()
  const i = p.indexOf('/')
  if (i > 0) {
    return { provider: p.slice(0, i), model: p.slice(i + 1) || p }
  }
  return { provider: '—', model: p || '—' }
}

function roleFromConfig(parsed: ParsedConfigSlice | null, agentId: string, isDefault: boolean): string {
  if (isDefault) return '默认代理'
  const agents = parsed?.agents
  if (!agents || typeof agents !== 'object') return `代理 · ${agentId}`

  const direct = (agents as Record<string, unknown>)[agentId]
  if (direct && typeof direct === 'object') {
    const o = direct as { role?: string; name?: string; label?: string }
    const r = o.role ?? o.name ?? o.label
    if (typeof r === 'string' && r.trim()) return r
  }

  const list = agents.list
  if (Array.isArray(list)) {
    const found = list.find((x) => x?.id === agentId || x?.agentId === agentId)
    if (found) {
      const r = found.role ?? found.name ?? found.label
      if (typeof r === 'string' && r.trim()) return r
    }
  }

  return `代理 · ${agentId}`
}

function formatDurationMs(ms: number | undefined): string {
  if (ms == null || Number.isNaN(ms) || ms <= 0) return '—'
  const sec = Math.max(0, ms / 1000)
  if (sec < 60) return sec < 10 ? `${sec.toFixed(1)} 秒` : `${Math.round(sec)} 秒`
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`
}

function sessionStartedMs(s: GatewaySessionRow): number {
  const u = s.startedAt ?? s.updatedAt
  if (u == null) return 0
  return typeof u === 'number' ? u : 0
}

function isRunningStatus(status: string | undefined): boolean {
  const x = (status ?? '').toLowerCase()
  return x === 'running' || x === 'working' || x === 'active'
}

function groupModelsByProvider(models: ApiModelRow[]): { provider: string; models: ApiModelRow[] }[] {
  const map = new Map<string, ApiModelRow[]>()
  for (const m of models) {
    const p = (m.provider ?? 'unknown').trim() || 'unknown'
    if (!map.has(p)) map.set(p, [])
    map.get(p)!.push(m)
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, list]) => ({
      provider,
      models: list.sort((x, y) => (x.name ?? x.id).localeCompare(y.name ?? y.id)),
    }))
}

function extractIdentityPrompt(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const root = payload as Record<string, unknown>
  const data = (root.data ?? root) as Record<string, unknown>
  const candidates = [
    data.systemPrompt,
    data.prompt,
    (data.identity as Record<string, unknown> | undefined)?.systemPrompt,
    (data.identity as Record<string, unknown> | undefined)?.prompt,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c
  }
  return null
}

function buildAgentInfos(
  gatewayAgents: Record<string, unknown>[],
  sessions: GatewaySessionRow[],
  parsed: ParsedConfigSlice | null,
): AgentInfo[] {
  const primary = parsed?.agents?.defaults?.model?.primary ?? ''
  const { provider: defaultProvider, model: defaultModel } = splitPrimaryModel(primary)

  const byAgent = new Map<string, GatewaySessionRow[]>()
  for (const s of sessions) {
    const aid = resolveSessionAgentId(s)
    if (!aid) continue
    if (!byAgent.has(aid)) byAgent.set(aid, [])
    byAgent.get(aid)!.push(s)
  }

  return gatewayAgents.map((g) => {
    const agentId = String((g as { agentId?: string }).agentId ?? 'unknown')
    const isDefault = Boolean((g as { isDefault?: boolean }).isDefault)
    const heartbeat = ((g as { heartbeat?: Record<string, unknown> }).heartbeat ?? {}) as {
      enabled?: boolean
      every?: string
      prompt?: string
    }
    const gwSessions = ((g as { sessions?: Record<string, unknown> }).sessions ?? {}) as {
      count?: number
      path?: string
    }

    const list = byAgent.get(agentId) ?? []
    const tokensToday = list.reduce((sum, x) => sum + (typeof x.totalTokens === 'number' ? x.totalTokens : 0), 0)
    const costToday = list.reduce(
      (sum, x) => sum + (typeof x.estimatedCostUsd === 'number' ? x.estimatedCostUsd : 0),
      0,
    )

    const hasRunning = list.some((x) => isRunningStatus(x.status))
    const status: AgentStatus = hasRunning || heartbeat.enabled ? 'working' : 'idle'

    const running = list.filter((x) => isRunningStatus(x.status))
    const latestActive = running.reduce<GatewaySessionRow | null>((best, cur) => {
      if (!best) return cur
      return sessionStartedMs(cur) >= sessionStartedMs(best) ? cur : best
    }, null)

    const hbEvery = heartbeat.every ?? ''
    const promptPreview = heartbeat.prompt ? String(heartbeat.prompt).slice(0, 120) : ''
    const heartbeatTask =
      heartbeat.enabled
        ? `心跳 ${hbEvery || '已启用'}${promptPreview ? ` · ${promptPreview}` : ''}`
        : ''

    const sessionTask =
      latestActive != null
        ? String(latestActive.displayName ?? latestActive.label ?? latestActive.key ?? '进行中会话')
        : ''

    const currentTask = sessionTask || heartbeatTask || (list.length > 0 ? `${list.length} 条会话` : '暂无任务')

    const hasCronForAgent = list.some((x) => parseSessionKeyChannelGroup(x.key) === 'cron')
    let triggerType: TriggerType = 'manual'
    if (heartbeat.enabled || hasCronForAgent) triggerType = 'scheduled'

    const contextUsage = Math.min(100, Math.round((tokensToday / DEFAULT_CONTEXT_TOKENS) * 100))
    const totalRuntime = list.reduce((sum, x) => sum + (typeof x.runtimeMs === 'number' ? x.runtimeMs : 0), 0)
    const uptime = totalRuntime > 0 ? formatDurationMs(totalRuntime) : '—'

    const gwCount = typeof gwSessions.count === 'number' ? gwSessions.count : 0
    const sessionCount = Math.max(list.length, gwCount)

    return {
      id: agentId,
      name: agentId,
      role: roleFromConfig(parsed, agentId, isDefault),
      status,
      model: defaultModel,
      provider: defaultProvider,
      currentTask,
      triggerType,
      tokensToday,
      costToday,
      contextUsage,
      uptime,
      memoryStatus: list.length > 0 ? '正常' : '—',
      sessionCount,
    }
  })
}

const MAIN_SESSION_KEY = 'agent:main:main'

function AgentCard({
  agent,
  onSelect,
  menuOpenAgentId,
  setMenuOpenAgentId,
  onTogglePause,
}: {
  agent: AgentInfo
  onSelect: (a: AgentInfo) => void
  menuOpenAgentId: string | null
  setMenuOpenAgentId: (id: string | null) => void
  onTogglePause: (a: AgentInfo) => void
}) {
  const sc = statusConfig[agent.status]
  const tc = triggerIcons[agent.triggerType]
  const menuOpen = menuOpenAgentId === agent.id

  return (
    <Card
      className={cn(
        'cursor-pointer hover:shadow-md transition-all group relative overflow-hidden',
        agent.status === 'working' && 'ring-1 ring-emerald-500/30',
        agent.status === 'error' && 'ring-1 ring-rose-500/30',
      )}
      onClick={() => onSelect(agent)}
    >
      {agent.status === 'working' && (
        <div className="absolute inset-0 bg-emerald-500/5 animate-pulse_slow pointer-events-none" />
      )}
      <CardContent className="p-4 relative">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center', sc.color)}>
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">{agent.name}</h3>
              <p className="text-[11px] text-muted-foreground">{agent.role}</p>
            </div>
          </div>
          <div className="relative shrink-0" data-agent-card-menu>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpenAgentId(menuOpen ? null : agent.id)
              }}
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </Button>
            {menuOpen && (
              <div
                className="absolute right-0 top-full mt-1 z-20 min-w-[128px] rounded-md border bg-popover py-1 shadow-md text-sm"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                  onClick={() => {
                    onSelect(agent)
                    setMenuOpenAgentId(null)
                  }}
                >
                  查看详情
                </button>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                  onClick={() => {
                    void (async () => {
                      try {
                        await api.sessionReset(MAIN_SESSION_KEY)
                        toast('会话已重置', 'success')
                      } catch {
                        toast('重置会话失败', 'error')
                      }
                      setMenuOpenAgentId(null)
                    })()
                  }}
                >
                  重置会话
                </button>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                  onClick={() => {
                    onTogglePause(agent)
                    setMenuOpenAgentId(null)
                  }}
                >
                  {agent.status === 'paused' ? '恢复' : '暂停'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-3">
          <Badge className={cn('text-[10px]', sc.color)}>
            <span className={cn('w-1.5 h-1.5 rounded-full mr-1', sc.dotColor)} />
            {sc.label}
          </Badge>
          <Badge variant="secondary" className="text-[10px]">
            <tc.icon className="w-2.5 h-2.5 mr-1" />
            {tc.label}
          </Badge>
        </div>

        <p className="text-xs text-muted-foreground mb-3 line-clamp-1">{agent.currentTask}</p>

        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted-foreground">
            模型: <span className="text-foreground font-medium">{agent.model}</span>
          </span>
          <span className="text-muted-foreground">
            Token: <span className="text-foreground font-medium">{(agent.tokensToday / 1000).toFixed(1)}K</span>
          </span>
        </div>

        <div className="mt-3 space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-muted-foreground">上下文</span>
            <span className={cn(
              'font-medium',
              agent.contextUsage > 80 ? 'text-rose-500' : agent.contextUsage > 60 ? 'text-amber-500' : 'text-muted-foreground',
            )}>
              {agent.contextUsage}%
            </span>
          </div>
          <Progress
            value={agent.contextUsage}
            className="h-1.5"
            indicatorClassName={
              agent.contextUsage > 80 ? 'bg-rose-500' : agent.contextUsage > 60 ? 'bg-amber-500' : 'bg-emerald-500'
            }
          />
        </div>
      </CardContent>
    </Card>
  )
}

function modelRowFullId(providerGroup: string, m: ApiModelRow): string {
  const p = (m.provider ?? providerGroup).trim() || providerGroup
  return `${p}/${m.id}`
}

function AgentDetailPanel({
  agent,
  onClose,
  modelsGrouped,
  onRefresh,
  onMainSessionModelApplied,
  savedPrompt,
  savedBoundaries,
  onSavePrompt,
  onSaveBoundaries,
  onTogglePause,
  onDelete,
}: {
  agent: AgentInfo
  onClose: () => void
  modelsGrouped: { provider: string; models: ApiModelRow[] }[]
  onRefresh: () => Promise<void>
  onMainSessionModelApplied: (fullModel: string) => void
  savedPrompt?: string
  savedBoundaries: BoundaryPermission[]
  onSavePrompt: (agentId: string, prompt: string) => void
  onSaveBoundaries: (agentId: string, boundaries: BoundaryPermission[]) => void
  onTogglePause: (agent: AgentInfo) => void
  onDelete: (agent: AgentInfo) => void
}) {
  const sc = statusConfig[agent.status]
  const [promptText, setPromptText] = useState('')
  const [promptLoading, setPromptLoading] = useState(true)
  const [boundaries, setBoundaries] = useState<BoundaryPermission[]>(savedBoundaries)

  const [selectedModelFull, setSelectedModelFull] = useState<string | null>(null)
  const [modelApplyLoading, setModelApplyLoading] = useState(false)
  const [modelApplyError, setModelApplyError] = useState<string | null>(null)
  const [modelApplySuccess, setModelApplySuccess] = useState<string | null>(null)

  useEffect(() => {
    setSelectedModelFull(null)
    setModelApplyError(null)
    setModelApplySuccess(null)
  }, [agent.id])

  useEffect(() => {
    setBoundaries(savedBoundaries)
  }, [savedBoundaries, agent.id])

  useEffect(() => {
    const placeholder = savedPrompt || `未能从网关加载系统提示词。你可在此填写「${agent.name}」的角色说明（仅本地草稿，需通过网关 API 保存）。`
    let cancelled = false
    setPromptLoading(true)
    setPromptText(placeholder)
    api
      .agentIdentity(agent.id)
      .then((res) => {
        if (cancelled) return
        const text = extractIdentityPrompt(res)
        setPromptText(text ?? placeholder)
      })
      .catch(() => {
        if (!cancelled) setPromptText(placeholder)
      })
      .finally(() => {
        if (!cancelled) setPromptLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [agent.id, agent.name])

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-lg bg-card border-l shadow-xl z-50 flex flex-col">
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-3">
          <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', sc.color)}>
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold">{agent.name}</h2>
            <p className="text-xs text-muted-foreground">{agent.role}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <Tabs defaultValue="info" className="w-full">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-4 h-auto py-0">
            {[
              { v: 'info', l: '基本信息' },
              { v: 'model', l: '模型切换' },
              { v: 'prompt', l: '角色设定' },
              { v: 'boundary', l: '权限边界' },
            ].map((t) => (
              <TabsTrigger key={t.v} value={t.v} className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-2.5 px-3 text-xs">
                {t.l}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="info" className="p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {[
                { l: '状态', v: sc.label },
                { l: '模型', v: `${agent.provider} / ${agent.model}` },
                { l: '触发方式', v: triggerIcons[agent.triggerType].label },
                { l: '累计运行', v: agent.uptime },
                { l: '今日 Token', v: `${agent.tokensToday.toLocaleString('zh-CN')}` },
                { l: '今日费用', v: `$${agent.costToday.toFixed(4)}` },
                { l: '上下文使用', v: `${agent.contextUsage}%（相对 ${(DEFAULT_CONTEXT_TOKENS / 1000).toFixed(0)}K）` },
                { l: '会话数', v: String(agent.sessionCount) },
                { l: '内存状态', v: agent.memoryStatus },
              ].map((item) => (
                <div key={item.l} className="p-3 rounded-lg bg-muted/50">
                  <p className="text-[11px] text-muted-foreground">{item.l}</p>
                  <p className="text-sm font-medium mt-0.5">{item.v}</p>
                </div>
              ))}
            </div>
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-[11px] text-muted-foreground mb-1">当前任务</p>
              <p className="text-sm">{agent.currentTask}</p>
            </div>
            <div className="flex gap-2">
              {agent.status === 'working' ? (
                <Button variant="outline" size="sm" onClick={() => onTogglePause(agent)}>
                  <Pause className="w-3.5 h-3.5 mr-1.5" /> 暂停
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => onTogglePause(agent)}>
                  <Play className="w-3.5 h-3.5 mr-1.5" /> 恢复
                </Button>
              )}
              <Button variant="outline" size="sm" className="text-destructive" onClick={() => onDelete(agent)}>
                <Trash2 className="w-3.5 h-3.5 mr-1.5" /> 删除
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="model" className="p-4 space-y-4">
            <div className="p-3 rounded-lg border bg-primary/5">
              <p className="text-xs text-muted-foreground">当前模型（配置默认）</p>
              <p className="text-sm font-semibold mt-1">{agent.provider} / {agent.model}</p>
            </div>
            <div>
              <p className="text-sm font-medium mb-2">网关可用模型（按供应商）</p>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {modelsGrouped.length === 0 ? (
                  <p className="text-xs text-muted-foreground px-1">暂无模型数据</p>
                ) : (
                  modelsGrouped.map(({ provider, models }) => (
                    <div key={provider} className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground px-1">{provider}</p>
                      {models.map((m) => {
                        const label = m.name?.trim() ? m.name : m.id
                        const fullId = modelRowFullId(provider, m)
                        const isCurrent = agent.provider === provider && (agent.model === label || agent.model === m.id)
                        const isSelected = selectedModelFull != null && selectedModelFull === fullId
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setSelectedModelFull(fullId)
                              setModelApplyError(null)
                              setModelApplySuccess(null)
                            }}
                            className={cn(
                              'w-full text-left px-3 py-2 rounded-md text-sm hover:bg-accent transition-colors flex items-center justify-between',
                              isCurrent && 'bg-primary/10 text-primary font-medium',
                              isSelected && 'ring-1 ring-primary/50',
                            )}
                          >
                            <span className="truncate">{label}</span>
                            {isCurrent && (
                              <Badge variant="default" className="text-[10px] shrink-0">当前</Badge>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>
            {modelApplyError && (
              <p className="text-xs text-destructive" role="alert">
                {modelApplyError}
              </p>
            )}
            {modelApplySuccess && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400" role="status">
                {modelApplySuccess}
              </p>
            )}
            <Button
              className="w-full"
              size="sm"
              disabled={!selectedModelFull || modelApplyLoading}
              onClick={() => {
                if (!selectedModelFull) return
                setModelApplyLoading(true)
                setModelApplyError(null)
                setModelApplySuccess(null)
                void (async () => {
                  try {
                    const res = (await api.sessionPatch(MAIN_SESSION_KEY, {
                      model: selectedModelFull,
                    })) as { ok?: boolean; error?: string }
                    if (res.ok === false) throw new Error(res.error || '模型切换失败')
                    setModelApplySuccess('模型已切换')
                    onMainSessionModelApplied(selectedModelFull)
                    await onRefresh()
                  } catch (e) {
                    setModelApplyError(e instanceof Error ? e.message : '模型切换失败')
                  } finally {
                    setModelApplyLoading(false)
                  }
                })()
              }}
            >
              {modelApplyLoading ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : (
                <MonitorCog className="w-3.5 h-3.5 mr-1.5" />
              )}
              应用模型切换
            </Button>
          </TabsContent>

          <TabsContent value="prompt" className="p-4 space-y-4">
            <div className="flex items-center gap-2 mb-2">
              <Brain className="w-4 h-4 text-primary" />
              <p className="text-sm font-medium">系统提示词</p>
            </div>
            {promptLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
                <Loader2 className="w-4 h-4 animate-spin" />
                正在加载…
              </div>
            ) : (
              <textarea
                className="w-full h-48 p-3 rounded-lg border bg-muted/30 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/50"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
              />
            )}
            <Button
              className="w-full"
              size="sm"
              disabled={promptLoading}
              onClick={() => onSavePrompt(agent.id, promptText)}
            >
              <Edit className="w-3.5 h-3.5 mr-1.5" /> 保存设定
            </Button>
          </TabsContent>

          <TabsContent value="boundary" className="p-4 space-y-4">
            <div className="flex items-center gap-2 mb-2">
              <Shield className="w-4 h-4 text-primary" />
              <p className="text-sm font-medium">权限边界配置</p>
            </div>
            {boundaries.map((perm) => (
              <div key={perm.label} className="flex items-center justify-between p-3 rounded-lg border">
                <div>
                  <p className="text-sm font-medium">{perm.label}</p>
                  <p className="text-xs text-muted-foreground">{perm.value}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setBoundaries((prev) => prev.map((item) => (
                    item.label === perm.label ? { ...item, enabled: !item.enabled } : item
                  )))}
                  className={cn(
                    'w-9 h-5 rounded-full flex items-center transition-colors cursor-pointer',
                    perm.enabled ? 'bg-emerald-500 justify-end' : 'bg-muted justify-start',
                  )}
                >
                  <div className="w-4 h-4 rounded-full bg-white shadow mx-0.5" />
                </button>
              </div>
            ))}
            <Button className="w-full" size="sm" onClick={() => onSaveBoundaries(agent.id, boundaries)}>
              <Settings2 className="w-3.5 h-3.5 mr-1.5" /> 保存权限配置
            </Button>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}

export default function AgentMatrix() {
  const refresh = useGatewayStore((s) => s.refresh)
  const gatewayAgents = useGatewayStore((s) => s.agents)

  const [initialLoading, setInitialLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [sessions, setSessions] = useState<GatewaySessionRow[]>([])
  const [apiModels, setApiModels] = useState<ApiModelRow[]>([])
  const [parsedConfig, setParsedConfig] = useState<ParsedConfigSlice | null>(null)

  const [selectedAgent, setSelectedAgent] = useState<AgentInfo | null>(null)
  const [menuOpenAgentId, setMenuOpenAgentId] = useState<string | null>(null)
  const [filter, setFilter] = useState<AgentStatus | 'all'>('all')
  const [statusOverrides, setStatusOverrides] = useState<Record<string, AgentStatus>>({})
  const [savedPrompts, setSavedPrompts] = useState<Record<string, string>>({})
  const [savedBoundaries, setSavedBoundaries] = useState<Record<string, BoundaryPermission[]>>({})
  const [hiddenAgentIds, setHiddenAgentIds] = useState<string[]>([])
  const [customAgents, setCustomAgents] = useState<AgentInfo[]>([])
  const [draftHydrated, setDraftHydrated] = useState(false)
  const [mainSessionModelOverride, setMainSessionModelOverride] = useState<{
    provider: string
    model: string
  } | null>(null)

  const handleMainSessionModelApplied = useCallback((fullModel: string) => {
    const { provider, model } = splitPrimaryModel(fullModel)
    setMainSessionModelOverride({ provider, model })
    setSelectedAgent((a) => (a && a.id === 'main' ? { ...a, provider, model } : a))
  }, [])

  const loadInitial = useCallback(async () => {
    setInitialLoading(true)
    setFetchError(null)
    try {
      const [sRes, mRes, cRes] = await Promise.all([
        api.sessions(),
        api.models(),
        api.config(),
        refresh().then(() => null),
      ])
      const s = sRes as { ok?: boolean; error?: string }
      const m = mRes as { ok?: boolean; error?: string; data?: { models?: ApiModelRow[] } }
      const c = cRes as { ok?: boolean; error?: string }
      if (s.ok === false) throw new Error(s.error || '加载会话失败')
      if (m.ok === false) throw new Error(m.error || '加载模型失败')
      if (c.ok === false) throw new Error(c.error || '加载配置失败')

      setSessions(extractSessions(sRes))
      setApiModels(Array.isArray(m.data?.models) ? m.data!.models! : [])
      const parsed = (cRes as { data?: { parsed?: ParsedConfigSlice } }).data?.parsed ?? null
      setParsedConfig(parsed)
    } catch (e) {
      setFetchError(e instanceof Error ? e.message : '加载失败')
      setSessions([])
      setApiModels([])
      setParsedConfig(null)
    } finally {
      setInitialLoading(false)
    }
  }, [refresh])

  useEffect(() => {
    void loadInitial()
  }, [loadInitial])

  const modelsGrouped = useMemo(() => groupModelsByProvider(apiModels), [apiModels])

  const agents = useMemo(() => {
    const base =
      Array.isArray(gatewayAgents) && gatewayAgents.length > 0
        ? buildAgentInfos(gatewayAgents as Record<string, unknown>[], sessions, parsedConfig)
        : []
    const mergedBase = base.map((a) => {
      const next = mainSessionModelOverride && a.id === 'main'
        ? { ...a, provider: mainSessionModelOverride.provider, model: mainSessionModelOverride.model }
        : a
      return statusOverrides[next.id] ? { ...next, status: statusOverrides[next.id] } : next
    })
    const mergedCustom = customAgents.map((a) => statusOverrides[a.id] ? { ...a, status: statusOverrides[a.id] } : a)
    return [...mergedBase, ...mergedCustom].filter((a) => !hiddenAgentIds.includes(a.id))
  }, [gatewayAgents, sessions, parsedConfig, mainSessionModelOverride, statusOverrides, hiddenAgentIds, customAgents])

  const filtered = filter === 'all' ? agents : agents.filter((a) => a.status === filter)
  const hasLocalDraft =
    Object.keys(statusOverrides).length > 0 ||
    Object.keys(savedPrompts).length > 0 ||
    Object.keys(savedBoundaries).length > 0 ||
    hiddenAgentIds.length > 0 ||
    customAgents.length > 0 ||
    mainSessionModelOverride != null

  useEffect(() => {
    if (draftHydrated) return
    const stored = loadLocalDraft<{
      statusOverrides?: Record<string, AgentStatus>
      savedPrompts?: Record<string, string>
      savedBoundaries?: Record<string, BoundaryPermission[]>
      hiddenAgentIds?: string[]
      customAgents?: AgentInfo[]
      mainSessionModelOverride?: { provider: string; model: string } | null
    }>(AGENTS_DRAFT_KEY)
    if (stored) {
      setStatusOverrides(stored.statusOverrides ?? {})
      setSavedPrompts(stored.savedPrompts ?? {})
      setSavedBoundaries(stored.savedBoundaries ?? {})
      setHiddenAgentIds(stored.hiddenAgentIds ?? [])
      setCustomAgents(stored.customAgents ?? [])
      setMainSessionModelOverride(stored.mainSessionModelOverride ?? null)
    }
    setDraftHydrated(true)
  }, [draftHydrated])

  useEffect(() => {
    if (!draftHydrated) return
    if (hasLocalDraft) {
      saveLocalDraft(AGENTS_DRAFT_KEY, {
        statusOverrides,
        savedPrompts,
        savedBoundaries,
        hiddenAgentIds,
        customAgents,
        mainSessionModelOverride,
      })
    } else {
      clearLocalDraft(AGENTS_DRAFT_KEY)
    }
  }, [
    draftHydrated,
    hasLocalDraft,
    statusOverrides,
    savedPrompts,
    savedBoundaries,
    hiddenAgentIds,
    customAgents,
    mainSessionModelOverride,
  ])

  useEffect(() => {
    if (!selectedAgent) return
    const latest = agents.find((agent) => agent.id === selectedAgent.id)
    if (!latest) {
      setSelectedAgent(null)
      return
    }
    if (
      latest.status !== selectedAgent.status ||
      latest.model !== selectedAgent.model ||
      latest.provider !== selectedAgent.provider ||
      latest.currentTask !== selectedAgent.currentTask ||
      latest.tokensToday !== selectedAgent.tokensToday ||
      latest.sessionCount !== selectedAgent.sessionCount
    ) {
      setSelectedAgent((prev) => (prev ? { ...prev, ...latest } : prev))
    }
  }, [agents, selectedAgent])

  const handleTogglePause = useCallback((agent: AgentInfo) => {
    const nextStatus: AgentStatus = agent.status === 'paused' ? 'idle' : 'paused'
    setStatusOverrides((prev) => ({ ...prev, [agent.id]: nextStatus }))
    setSelectedAgent((prev) => prev && prev.id === agent.id ? { ...prev, status: nextStatus } : prev)
    toast(nextStatus === 'paused' ? `已暂停 ${agent.name}` : `已恢复 ${agent.name}`, 'success')
  }, [])

  const handleDeleteAgent = useCallback((agent: AgentInfo) => {
    if (!window.confirm(`确认移除代理「${agent.name}」吗？`)) return
    setHiddenAgentIds((prev) => [...new Set([...prev, agent.id])])
    setCustomAgents((prev) => prev.filter((item) => item.id !== agent.id))
    setSelectedAgent(null)
    toast(`已移除 ${agent.name}`, 'success')
  }, [])

  const handleSavePrompt = useCallback((agentId: string, prompt: string) => {
    setSavedPrompts((prev) => ({ ...prev, [agentId]: prompt }))
    toast('角色设定已保存为本地草稿', 'success')
  }, [])

  const handleSaveBoundaries = useCallback((agentId: string, boundaries: BoundaryPermission[]) => {
    setSavedBoundaries((prev) => ({ ...prev, [agentId]: boundaries.map((item) => ({ ...item })) }))
    toast('权限边界已保存', 'success')
  }, [])

  const handleAddAgent = () => {
    const name = window.prompt('请输入新代理 ID', `agent-${customAgents.length + 1}`)
    if (!name || !name.trim()) return
    const id = name.trim()
    const exists = agents.some((agent) => agent.id === id)
    if (exists) {
      toast('该代理已存在', 'error')
      return
    }
    const newAgent: AgentInfo = {
      id,
      name: id,
      role: '自定义代理',
      status: 'idle',
      model: mainSessionModelOverride?.model ?? '—',
      provider: mainSessionModelOverride?.provider ?? '—',
      currentTask: '等待分配任务',
      triggerType: 'manual',
      tokensToday: 0,
      costToday: 0,
      contextUsage: 0,
      uptime: '—',
      memoryStatus: '—',
      sessionCount: 0,
    }
    setCustomAgents((prev) => [...prev, newAgent])
    setHiddenAgentIds((prev) => prev.filter((item) => item !== id))
    toast(`已新增代理 ${id}`, 'success')
  }

  const handleExportDraft = () => {
    downloadJsonFile(`openclaw-agent-matrix-draft-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, {
      exportedAt: new Date().toISOString(),
      statusOverrides,
      savedPrompts,
      savedBoundaries,
      hiddenAgentIds,
      customAgents,
      mainSessionModelOverride,
    })
    toast('代理矩阵草稿已导出', 'success')
  }

  const handleImportDraft = async () => {
    try {
      const payload = await pickJsonFile() as {
        statusOverrides?: Record<string, AgentStatus>
        savedPrompts?: Record<string, string>
        savedBoundaries?: Record<string, BoundaryPermission[]>
        hiddenAgentIds?: string[]
        customAgents?: AgentInfo[]
        mainSessionModelOverride?: { provider: string; model: string } | null
      }
      setStatusOverrides(payload.statusOverrides ?? {})
      setSavedPrompts(payload.savedPrompts ?? {})
      setSavedBoundaries(payload.savedBoundaries ?? {})
      setHiddenAgentIds(payload.hiddenAgentIds ?? [])
      setCustomAgents(payload.customAgents ?? [])
      setMainSessionModelOverride(payload.mainSessionModelOverride ?? null)
      toast('代理矩阵草稿已导入', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败', 'error')
    }
  }

  const handleResetDraft = () => {
    if (!window.confirm('确认丢弃代理矩阵本地草稿并恢复为网关数据吗？')) return
    setStatusOverrides({})
    setSavedPrompts({})
    setSavedBoundaries({})
    setHiddenAgentIds([])
    setCustomAgents([])
    setMainSessionModelOverride(null)
    clearLocalDraft(AGENTS_DRAFT_KEY)
    toast('已恢复为 Gateway 数据', 'success')
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">Agent 矩阵</h1>
          <p className="text-sm text-muted-foreground mt-1">管理和监控所有 AI 代理的实时状态</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={initialLoading} onClick={() => void loadInitial()}>
            <RefreshCw className={cn('w-4 h-4 mr-2', initialLoading && 'animate-spin')} />
            刷新
          </Button>
          <Button size="sm" disabled={initialLoading} onClick={handleAddAgent}>
            <Plus className="w-4 h-4 mr-2" /> 新增代理
          </Button>
        </div>
      </div>

      <Card className={cn(
        'border-dashed',
        hasLocalDraft ? 'border-amber-500/40 bg-amber-500/5' : 'border-border/60',
      )}>
        <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-sm">
            <p className="font-medium">Agent 矩阵当前含本地草稿能力</p>
            <p className="text-muted-foreground text-xs mt-1">
              角色设定、权限边界、暂停状态和自定义代理目前仅保存在面板本地，不会直接修改网关内部配置。
              {hasLocalDraft ? ' 当前存在未同步到网关的本地变更。' : ' 当前显示的是网关实时数据。'}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={() => void handleImportDraft()}>
              <Upload className="w-4 h-4 mr-2" /> 导入草稿
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportDraft}>
              <Download className="w-4 h-4 mr-2" /> 导出草稿
            </Button>
            <Button variant="outline" size="sm" disabled={!hasLocalDraft} onClick={handleResetDraft}>
              <RotateCcw className="w-4 h-4 mr-2" /> 恢复网关数据
            </Button>
          </div>
        </CardContent>
      </Card>

      {fetchError && (
        <div
          className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100"
          role="alert"
        >
          <span>部分数据加载异常：{fetchError}</span>
        </div>
      )}

      {initialLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          正在从网关加载会话、模型与配置…
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        {(['all', 'working', 'idle', 'waiting', 'error', 'paused'] as const).map((s) => (
          <Button
            key={s}
            variant={filter === s ? 'default' : 'outline'}
            size="sm"
            disabled={initialLoading}
            onClick={() => setFilter(s)}
          >
            {s === 'all' ? '全部' : statusConfig[s].label}
            <span className="ml-1.5 text-xs opacity-70">
              {s === 'all' ? agents.length : agents.filter((a) => a.status === s).length}
            </span>
          </Button>
        ))}
      </div>

      {/* Grid */}
      {!initialLoading && agents.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-8 flex flex-col items-center justify-center text-center gap-2">
            <Bot className="w-10 h-10 text-muted-foreground" />
            <p className="font-medium">未检测到代理数据</p>
            <p className="text-sm text-muted-foreground">请确认网关已连接且健康检查返回 Agent 列表。</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {initialLoading
            ? [0, 1, 2, 3].map((i) => (
                <Card key={i} className="overflow-hidden">
                  <CardContent className="p-4 space-y-3 animate-pulse">
                    <div className="flex gap-2">
                      <div className="w-8 h-8 rounded-lg bg-muted" />
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-24 bg-muted rounded" />
                        <div className="h-3 w-32 bg-muted rounded" />
                      </div>
                    </div>
                    <div className="h-3 w-full bg-muted rounded" />
                    <div className="h-1.5 w-full bg-muted rounded" />
                  </CardContent>
                </Card>
              ))
            : filtered.map((agent) => (
                <AgentCard
                  key={agent.id}
                  agent={agent}
                  onSelect={setSelectedAgent}
                  menuOpenAgentId={menuOpenAgentId}
                  setMenuOpenAgentId={setMenuOpenAgentId}
                  onTogglePause={handleTogglePause}
                />
              ))}
        </div>
      )}

      {/* Detail panel */}
      {selectedAgent && (
        <>
          <div className="fixed inset-0 bg-black/30 z-40" onClick={() => setSelectedAgent(null)} />
          <AgentDetailPanel
            agent={selectedAgent}
            onClose={() => setSelectedAgent(null)}
            modelsGrouped={modelsGrouped}
            onRefresh={loadInitial}
            onMainSessionModelApplied={handleMainSessionModelApplied}
            savedPrompt={savedPrompts[selectedAgent.id]}
            savedBoundaries={savedBoundaries[selectedAgent.id] ?? DEFAULT_BOUNDARIES}
            onSavePrompt={handleSavePrompt}
            onSaveBoundaries={handleSaveBoundaries}
            onTogglePause={handleTogglePause}
            onDelete={handleDeleteAgent}
          />
        </>
      )}
    </div>
  )
}
