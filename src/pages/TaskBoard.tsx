import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Loader2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ChevronRight,
  ChevronDown,
  Timer,
  Bot,
  RefreshCw,
  LayoutList,
  AlarmClock,
  Hash,
  DollarSign,
  Activity,
  SendHorizonal,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import {
  buildInterventionActivityItems,
  buildInterventionAuditMessage,
  buildInterventionFollowupMessage,
  inferInterventionSuggestion,
  InterventionFollowupPatch,
  InterventionSessionLike,
  InterventionStatus,
  InterventionSuggestion,
  interventionStatusLabel,
  interventionStatusStyle,
  ReviewActivityItem,
  SessionInterventionRecord,
} from '@/lib/interventions'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { usePanelInterventionsStore } from '@/stores/panel-interventions'

/** Normalized session status for UI */
type SessionUiStatus = 'done' | 'in_progress' | 'error' | 'idle'

interface GatewaySession {
  key: string
  kind?: string
  displayName?: string
  label?: string
  status?: string
  updatedAt?: number
  sessionId?: string
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  estimatedCostUsd?: number
  startedAt?: number
  endedAt?: number
  runtimeMs?: number
  modelProvider?: string
  model?: string
}

interface CronJob {
  id: string
  agentId?: string
  name: string
  description?: string
  enabled: boolean
  schedule?: { kind?: string; expr?: string; tz?: string }
  delivery?: { mode?: string; channel?: string; to?: string }
  state?: {
    nextRunAtMs?: number
    lastRunAtMs?: number
    lastRunStatus?: string
    lastDurationMs?: number
    consecutiveErrors?: number
  }
}

interface AgentOption {
  id: string
  label: string
}

interface ReviewQueueItem {
  session: GatewaySession
  record: SessionInterventionRecord | null
  suggestion: InterventionSuggestion | null
}

type ReviewFilter = 'all' | InterventionStatus
type ReviewOriginFilter = 'all' | 'manual' | 'suggested'
type ReviewActivityWindow = '24h' | '7d' | 'all'

function mapSessionStatus(raw?: string): SessionUiStatus {
  const s = (raw ?? '').toLowerCase()
  if (s === 'done') return 'done'
  if (s === 'running') return 'in_progress'
  if (s === 'error') return 'error'
  return 'idle'
}

function sessionStatusLabel(ui: SessionUiStatus): string {
  switch (ui) {
    case 'done':
      return '已完成'
    case 'in_progress':
      return '进行中'
    case 'error':
      return '错误'
    default:
      return '空闲'
  }
}

function sessionStatusStyle(ui: SessionUiStatus): { badge: string; icon: typeof CheckCircle2; progressClass: string } {
  switch (ui) {
    case 'done':
      return {
        badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
        icon: CheckCircle2,
        progressClass: 'bg-emerald-500',
      }
    case 'in_progress':
      return {
        badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
        icon: Loader2,
        progressClass: 'bg-blue-500',
      }
    case 'error':
      return {
        badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
        icon: XCircle,
        progressClass: 'bg-rose-500',
      }
    default:
      return {
        badge: 'bg-muted text-muted-foreground border-border',
        icon: Timer,
        progressClass: 'bg-muted-foreground/40',
      }
  }
}

function formatTs(ms: number | undefined): string {
  if (ms == null || Number.isNaN(ms)) return '—'
  return new Date(ms).toLocaleString('zh-CN')
}

function formatDurationMs(ms: number | undefined): string {
  if (ms == null || Number.isNaN(ms)) return '—'
  if (ms >= 60000) {
    const minutes = Math.floor(ms / 60000)
    const seconds = Math.floor((ms % 60000) / 1000)
    return seconds > 0 ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分`
  }
  const sec = Math.max(0, ms / 1000)
  return sec < 10 ? `${sec.toFixed(1)} 秒` : `${Math.round(sec)} 秒`
}

function extractSessions(payload: unknown): GatewaySession[] {
  if (!payload || typeof payload !== 'object') return []
  const p = payload as Record<string, unknown>
  const inner =
    p.ok === true && p.data != null && typeof p.data === 'object'
      ? (p.data as Record<string, unknown>)
      : (p as Record<string, unknown>)

  if (Array.isArray(inner)) return inner as GatewaySession[]

  const sess = inner.sessions
  if (Array.isArray(sess)) return sess as GatewaySession[]
  if (sess && typeof sess === 'object' && !Array.isArray(sess)) {
    const o = sess as Record<string, unknown>
    if (Array.isArray(o.recent)) return o.recent as GatewaySession[]
    return Object.values(sess).filter(
      (x): x is GatewaySession =>
        x != null && typeof x === 'object' && ('key' in x || 'sessionId' in x),
    )
  }

  if (Array.isArray(inner.recent)) return inner.recent as GatewaySession[]

  return []
}

function extractCronJobs(payload: unknown): CronJob[] {
  if (!payload || typeof payload !== 'object') return []
  const p = payload as Record<string, unknown>
  const inner =
    p.ok === true && p.data != null && typeof p.data === 'object'
      ? (p.data as Record<string, unknown>)
      : (p as Record<string, unknown>)
  const jobs = inner.jobs
  return Array.isArray(jobs) ? (jobs as CronJob[]) : []
}

function extractAgentOptions(payload: unknown): AgentOption[] {
  const fallback = [{ id: 'main', label: '主 Agent（main）' }]
  if (!payload || typeof payload !== 'object') return fallback
  const root = payload as Record<string, unknown>
  const inner =
    root.ok === true && root.data != null && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root
  const agents = Array.isArray(inner.agents) ? inner.agents : []
  const deduped = new Map<string, AgentOption>()
  for (const item of agents) {
    if (!item || typeof item !== 'object') continue
    const agent = item as Record<string, unknown>
    const id =
      (typeof agent.agentId === 'string' && agent.agentId) ||
      (typeof agent.id === 'string' && agent.id) ||
      ''
    if (!id) continue
    const name =
      (typeof agent.displayName === 'string' && agent.displayName) ||
      (typeof agent.name === 'string' && agent.name) ||
      id
    deduped.set(id, { id, label: id === 'main' ? `${name}（main）` : name })
  }
  if (!deduped.has('main')) {
    deduped.set('main', fallback[0])
  }
  return [...deduped.values()].sort((a, b) => {
    if (a.id === 'main') return -1
    if (b.id === 'main') return 1
    return a.label.localeCompare(b.label, 'zh-CN')
  })
}

function buildTaskSessionKey(agentId: string): string {
  return `agent:${agentId}:panel:task:${Date.now().toString(36)}`
}

function sessionProgressValue(ui: SessionUiStatus): number {
  if (ui === 'done') return 100
  if (ui === 'error') return 100
  if (ui === 'in_progress') return 42
  return 12
}

/** 与 AgentMatrix 中 agent:*:main 主会话约定一致 */
function isMainSession(session: GatewaySession): boolean {
  const kind = (session.kind ?? '').toLowerCase()
  if (kind === 'main') return true
  const key = session.key ?? ''
  const tail = key.split(':').pop() ?? ''
  return tail === 'main'
}

function ReviewQueueItemCard({
  item,
  agentOptions,
  onSaveLocal,
  onClearLocal,
  onSyncMessage,
  onCreateFollowupTask,
  onFocusSession,
  onOpenCollaboration,
}: {
  item: ReviewQueueItem
  agentOptions: AgentOption[]
  onSaveLocal: (
    sessionKey: string,
    status: InterventionStatus,
    note: string,
    noteSyncedAt?: number,
    patch?: InterventionFollowupPatch,
  ) => Promise<void>
  onClearLocal: (sessionKey: string) => Promise<void>
  onSyncMessage: (sessionKey: string, message: string) => Promise<void>
  onCreateFollowupTask: (params: {
    sourceSession: GatewaySession
    targetAgentId: string
    status: InterventionStatus
    note: string
  }) => Promise<string>
  onFocusSession: (sessionKey: string) => void
  onOpenCollaboration: (sessionKey: string, tab?: 'messages' | 'timeline' | 'handoff' | 'topology') => void
}) {
  const [note, setNote] = useState(item.record?.note ?? '')
  const [busyStatus, setBusyStatus] = useState<InterventionStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [followupTarget, setFollowupTarget] = useState('main')
  const [followupLoading, setFollowupLoading] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    setNote(item.record?.note ?? '')
  }, [item.record?.note, item.session.key])

  useEffect(() => {
    if (!agentOptions.some((item) => item.id === followupTarget)) {
      setFollowupTarget(agentOptions[0]?.id ?? 'main')
    }
  }, [agentOptions, followupTarget])

  const currentStatus = item.record?.status ?? item.suggestion?.status ?? 'pending_review'
  const title = item.session.displayName || item.session.label || item.session.key
  const originLabel = item.record ? '人工标记' : '系统推断'

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text })
    window.setTimeout(() => setFeedback(null), 3600)
  }

  const handleSaveStatus = async (status: InterventionStatus) => {
    setBusyStatus(status)
    try {
      await onSaveLocal(item.session.key, status, note.trim(), item.record?.noteSyncedAt)
      showFeedback('success', `已标记为${interventionStatusLabel(status)}`)
    } catch (e) {
      showFeedback('error', e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusyStatus(null)
    }
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      const message = buildInterventionAuditMessage(currentStatus, note)
      await onSyncMessage(item.session.key, message)
      await onSaveLocal(item.session.key, currentStatus, note.trim(), Date.now())
      showFeedback('success', '已写回会话消息')
    } catch (e) {
      showFeedback('error', e instanceof Error ? e.message : '写回失败')
    } finally {
      setSyncing(false)
    }
  }

  const handleCreateFollowup = async () => {
    setFollowupLoading(true)
    try {
      const targetAgentId = followupTarget.trim() || 'main'
      const targetLabel = agentOptions.find((agent) => agent.id === targetAgentId)?.label ?? targetAgentId
      const createdKey = await onCreateFollowupTask({
        sourceSession: item.session,
        targetAgentId,
        status: currentStatus,
        note,
      })
      await onSaveLocal(item.session.key, 'approved', note.trim(), item.record?.noteSyncedAt, {
        followupSessionKey: createdKey,
        followupAgentId: targetAgentId,
        followupCreatedAt: Date.now(),
      })
      showFeedback('success', `已转为续办任务并派发到 ${targetLabel}（${createdKey}）`)
      onFocusSession(createdKey)
    } catch (e) {
      showFeedback('error', e instanceof Error ? e.message : '续办派发失败')
    } finally {
      setFollowupLoading(false)
    }
  }

  return (
    <div className="rounded-lg border p-4 bg-card space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-medium truncate">{title}</p>
            <Badge variant="outline" className={cn('text-[10px]', interventionStatusStyle(currentStatus))}>
              {interventionStatusLabel(currentStatus)}
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              {originLabel}
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground mt-1 break-all">{item.session.key}</p>
        </div>
        <div className="text-[11px] text-muted-foreground shrink-0">
          更新于 {formatTs(item.record?.updatedAt ?? item.session.updatedAt)}
        </div>
      </div>

      <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
        {item.record?.status
          ? '当前为人工确认状态，可继续调整或写回会话。'
          : item.suggestion?.reason ?? '当前会话已进入人工介入队列。'}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {(['pending_review', 'approved', 'rejected', 'on_hold'] as InterventionStatus[]).map((status) => (
          <Button
            key={status}
            type="button"
            size="sm"
            variant={currentStatus === status ? 'default' : 'outline'}
            className="h-8 text-xs"
            disabled={syncing || busyStatus != null}
            onClick={() => void handleSaveStatus(status)}
          >
            {busyStatus === status ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
            {interventionStatusLabel(status)}
          </Button>
        ))}
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">人工备注</label>
        <textarea
          className="w-full min-h-20 p-3 rounded-lg border bg-background text-sm resize-y outline-none"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="记录审批意见、阻塞原因、下一步建议..."
          disabled={syncing}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-3">
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">续办目标 Agent</label>
          <select
            className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
            value={followupTarget}
            onChange={(e) => setFollowupTarget(e.target.value)}
            disabled={syncing || followupLoading}
          >
            {agentOptions.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.label}
              </option>
            ))}
          </select>
        </div>
        <div className="rounded-lg border border-dashed bg-primary/5 px-3 py-2 text-[11px] text-muted-foreground">
          续办任务会自动附带来源会话键、当前人工结论与备注，创建新的面板任务会话后派发到目标 Agent。
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <Button type="button" size="sm" disabled={syncing} onClick={() => void handleSync()}>
          {syncing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <SendHorizonal className="w-4 h-4 mr-2" />}
          写回会话
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={syncing || followupLoading}
          onClick={() => onOpenCollaboration(item.session.key, 'timeline')}
        >
          查看协作
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={syncing || followupLoading}
          onClick={() => void handleCreateFollowup()}
        >
          {followupLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <SendHorizonal className="w-4 h-4 mr-2" />}
          转为续办任务
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={syncing || followupLoading || clearing || !item.record}
          onClick={() => {
            void (async () => {
              setClearing(true)
              try {
                await onClearLocal(item.session.key)
                showFeedback('success', '已清除人工标记')
              } catch (e) {
                showFeedback('error', e instanceof Error ? e.message : '清除失败')
              } finally {
                setClearing(false)
              }
            })()
          }}
        >
          {clearing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : null}
          清除标记
        </Button>
        {item.record?.noteSyncedAt ? (
          <span className="text-[11px] text-muted-foreground">最近写回：{formatTs(item.record.noteSyncedAt)}</span>
        ) : null}
      </div>

      {item.record?.followupSessionKey ? (
        <div className="rounded-lg border border-dashed bg-secondary/30 px-3 py-2 text-[11px] text-muted-foreground space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span>
              最近续办会话：{item.record.followupSessionKey}
              {item.record.followupAgentId ? ` · 目标 ${item.record.followupAgentId}` : ''}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px] px-2"
              onClick={() => onFocusSession(item.record!.followupSessionKey!)}
            >
              定位会话
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px] px-2"
              onClick={() => onOpenCollaboration(item.record!.followupSessionKey!, 'timeline')}
            >
              协作页查看
            </Button>
          </div>
          {item.record.followupCreatedAt ? (
            <div>创建于：{formatTs(item.record.followupCreatedAt)}</div>
          ) : null}
        </div>
      ) : null}

      {feedback ? (
        <div
          className={cn(
            'rounded-lg border px-3 py-2 text-sm',
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
          )}
        >
          {feedback.text}
        </div>
      ) : null}
    </div>
  )
}

function SessionCard({
  session,
  intervention,
  suggestion,
  highlighted,
  onRefetch,
  mutationBlocked,
  mutationBlockedText,
}: {
  session: GatewaySession
  intervention?: SessionInterventionRecord | null
  suggestion?: InterventionSuggestion | null
  highlighted?: boolean
  onRefetch: () => Promise<void>
  mutationBlocked: boolean
  mutationBlockedText: string
}) {
  const [expanded, setExpanded] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const ui = mapSessionStatus(session.status)
  const style = sessionStatusStyle(ui)
  const StatusIcon = style.icon
  const title = session.displayName || session.label || session.key
  const modelStr = [session.modelProvider, session.model].filter(Boolean).join(' · ') || '—'
  const main = isMainSession(session)
  const sessionKey = session.key
  const interventionStatus = intervention?.status ?? suggestion?.status ?? null

  const handleResetClick = async () => {
    setActionError(null)
    if (!sessionKey) {
      setActionError('缺少会话键')
      return
    }
    if (mutationBlocked) {
      setActionError(mutationBlockedText)
      return
    }
    setResetLoading(true)
    try {
      const res = (await api.sessionReset(sessionKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '重置失败')
      await onRefetch()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '重置失败')
    } finally {
      setResetLoading(false)
    }
  }

  const handleDeleteClick = async () => {
    setActionError(null)
    if (!sessionKey) {
      setActionError('缺少会话键')
      return
    }
    if (mutationBlocked) {
      setActionError(mutationBlockedText)
      return
    }
    setDeleteLoading(true)
    try {
      const res = (await api.sessionDelete(sessionKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '删除失败')
      await onRefetch()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败')
    } finally {
      setDeleteLoading(false)
    }
  }

  return (
    <div
      id={`task-session-${encodeURIComponent(sessionKey)}`}
      className={cn(
        'p-3 rounded-lg border bg-card hover:shadow-sm transition-all cursor-pointer',
        highlighted && 'ring-2 ring-primary/50 border-primary/40 bg-primary/5',
      )}
      onClick={() => setExpanded(!expanded)}
    >
        <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <Badge variant="outline" className={cn('text-[10px] px-1.5 py-0', style.badge)}>
              <StatusIcon className={cn('w-3 h-3 mr-0.5', ui === 'in_progress' && 'animate-spin')} />
              {sessionStatusLabel(ui)}
            </Badge>
            {interventionStatus ? (
              <Badge variant="outline" className={cn('text-[10px] px-1.5 py-0', interventionStatusStyle(interventionStatus))}>
                {intervention ? '人工' : '推断'} · {interventionStatusLabel(interventionStatus)}
              </Badge>
            ) : null}
            <h4 className="text-sm font-medium truncate">{title}</h4>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
            <Bot className="w-3 h-3 shrink-0" />
            <span className="break-all">{modelStr}</span>
            <span>·</span>
            <Timer className="w-3 h-3 shrink-0" />
            <span>{formatDurationMs(session.runtimeMs)}</span>
          </div>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
        )}
      </div>

      <div className="mt-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
          <span className="text-muted-foreground">状态进度</span>
          <span className="font-medium">{sessionProgressValue(ui)}%</span>
        </div>
        <Progress
          value={sessionProgressValue(ui)}
          className={cn('h-1.5', ui === 'in_progress' && '[&>div]:animate-pulse')}
          indicatorClassName={style.progressClass}
        />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-0.5">
          <Hash className="w-3 h-3" />
          tokens {session.totalTokens ?? '—'}
          {(session.inputTokens != null || session.outputTokens != null) && (
            <span className="text-[10px] opacity-80">
              （入 {session.inputTokens ?? '—'} / 出 {session.outputTokens ?? '—'}）
            </span>
          )}
        </span>
        <span className="inline-flex items-center gap-0.5">
          <DollarSign className="w-3 h-3" />
          {session.estimatedCostUsd != null ? `$${session.estimatedCostUsd.toFixed(4)}` : '—'}
        </span>
      </div>

      <div
        className="mt-2 flex flex-wrap items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <HighRiskActionButton
          variant="outline"
          size="sm"
          className="h-7 text-[11px] px-2"
          idleLabel="重置"
          confirmLabel="确认重置"
          busyLabel="重置中…"
          riskLabel="上下文清空"
          riskText="再次点击将重置该会话上下文，但会保留会话入口与卡片。"
          loading={resetLoading}
          disabled={resetLoading || deleteLoading || !sessionKey || mutationBlocked}
          onConfirm={handleResetClick}
        />
        {!main && (
          <HighRiskActionButton
            variant="outline"
            size="sm"
            className="h-7 text-[11px] px-2 text-rose-700 border-rose-500/30 hover:bg-rose-500/10 dark:text-rose-400"
            idleLabel="删除"
            confirmLabel="确认删除"
            busyLabel="删除中…"
            riskLabel="不可恢复"
            riskMeta="会话记录会被删除"
            riskText="再次点击将删除该会话记录，此操作通常不可恢复。"
            tone="danger"
            loading={deleteLoading}
            disabled={resetLoading || deleteLoading || !sessionKey || mutationBlocked}
            onConfirm={handleDeleteClick}
          />
        )}
        {actionError && (
          <span className="text-[11px] text-rose-600 dark:text-rose-400 w-full sm:w-auto">{actionError}</span>
        )}
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t space-y-1.5 text-[11px]">
          <p className="font-medium text-muted-foreground">详情</p>
          <div className="grid gap-1 text-xs">
            {suggestion && !intervention && (
              <div className="rounded-md border border-dashed bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground mb-1">
                人工介入建议：{suggestion.reason}
              </div>
            )}
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <span className="text-muted-foreground">会话键</span>
              <span className="font-mono text-[10px] break-all w-full sm:w-auto sm:max-w-[65%] sm:text-right">{session.key}</span>
            </div>
            {session.sessionId && (
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <span className="text-muted-foreground">sessionId</span>
                <span className="font-mono text-[10px] break-all w-full sm:w-auto sm:max-w-[65%] sm:text-right">{session.sessionId}</span>
              </div>
            )}
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <span className="text-muted-foreground">更新于</span>
              <span>{formatTs(session.updatedAt)}</span>
            </div>
            {session.startedAt != null && (
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <span className="text-muted-foreground">开始</span>
                <span>{formatTs(session.startedAt)}</span>
              </div>
            )}
            {session.endedAt != null && (
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <span className="text-muted-foreground">结束</span>
                <span>{formatTs(session.endedAt)}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CronJobCard({
  job,
  onRefetch,
  mutationBlocked,
  mutationBlockedText,
}: {
  job: CronJob
  onRefetch: () => Promise<void>
  mutationBlocked: boolean
  mutationBlockedText: string
}) {
  const [runLoading, setRunLoading] = useState(false)
  const [toggleLoading, setToggleLoading] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const expr = job.schedule?.expr ?? '—'
  const tz = job.schedule?.tz ?? ''
  const scheduleLine = tz ? `${expr}（${tz}）` : expr

  const showFeedback = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text })
    window.setTimeout(() => setFeedback(null), 3200)
  }

  const handleRun = async () => {
    if (mutationBlocked) {
      showFeedback('err', mutationBlockedText)
      return
    }
    setRunLoading(true)
    setFeedback(null)
    try {
      const res = (await api.cronRun(job.id)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '执行失败')
      await onRefetch()
      showFeedback('ok', `已触发任务「${job.name}」立即执行`)
    } catch (e) {
      showFeedback('err', e instanceof Error ? e.message : '执行失败')
    } finally {
      setRunLoading(false)
    }
  }

  const handleToggle = async () => {
    if (mutationBlocked) {
      showFeedback('err', mutationBlockedText)
      return
    }
    setToggleLoading(true)
    setFeedback(null)
    try {
      const next = !job.enabled
      const res = (await api.cronUpdate(job.id, { enabled: next })) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '更新失败')
      await onRefetch()
      showFeedback('ok', next ? `已启用任务「${job.name}」` : `已停用任务「${job.name}」`)
    } catch (e) {
      showFeedback('err', e instanceof Error ? e.message : '更新失败')
    } finally {
      setToggleLoading(false)
    }
  }

  return (
    <div className="p-3 rounded-lg border bg-card hover:shadow-sm transition-all space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h4 className="text-sm font-medium truncate">{job.name}</h4>
            <Badge
              variant="outline"
              className={cn(
                'text-[10px]',
                job.enabled
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {job.enabled ? '已启用' : '已停用'}
            </Badge>
          </div>
          {job.description ? (
            <p className="text-[11px] text-muted-foreground line-clamp-2">{job.description}</p>
          ) : null}
        </div>
        <AlarmClock className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
      </div>

      <div className="rounded-md bg-muted/50 px-2 py-1.5 font-mono text-[10px] text-muted-foreground break-all">
        {scheduleLine}
      </div>

      <div
        className="flex flex-wrap items-center gap-2"
      >
        <HighRiskActionButton
          variant="outline"
          size="sm"
          className="h-7 text-[11px] px-2"
          idleLabel="立即执行"
          confirmLabel="确认执行"
          busyLabel="执行中…"
          riskLabel="即时执行"
          riskMeta="将跳过原定计划时间"
          riskText="再次点击将立即触发该定时任务执行，不等待下一次计划时间。"
          loading={runLoading}
          disabled={runLoading || toggleLoading || mutationBlocked}
          onConfirm={handleRun}
        />
        <HighRiskActionButton
          variant="outline"
          size="sm"
          className="h-7 text-[11px] px-2"
          idleLabel={job.enabled ? '停用' : '启用'}
          confirmLabel={job.enabled ? '确认停用' : '确认启用'}
          busyLabel="更新中…"
          riskLabel="调度变更"
          riskMeta="会影响后续自动调度"
          riskText={`再次点击将${job.enabled ? '停用' : '启用'}该定时任务，并影响后续自动调度。`}
          loading={toggleLoading}
          disabled={runLoading || toggleLoading || mutationBlocked}
          onConfirm={handleToggle}
        />
        {feedback && (
          <span
            className={cn(
              'text-[11px]',
              feedback.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
            )}
          >
            {feedback.text}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <Activity className="w-3.5 h-3.5 shrink-0" />
          <span>下次运行：{formatTs(job.state?.nextRunAtMs)}</span>
        </div>
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>
            上次：{formatTs(job.state?.lastRunAtMs)}
            {job.state?.lastRunStatus != null && (
              <Badge variant="secondary" className="ml-1.5 text-[9px] px-1 py-0">
                {job.state.lastRunStatus}
              </Badge>
            )}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-muted-foreground sm:col-span-2">
          <Timer className="w-3.5 h-3.5 shrink-0" />
          <span>上次耗时：{formatDurationMs(job.state?.lastDurationMs)}</span>
          {job.state?.consecutiveErrors != null && job.state.consecutiveErrors > 0 && (
            <span className="text-rose-600 dark:text-rose-400">· 连续错误 {job.state.consecutiveErrors}</span>
          )}
        </div>
      </div>

      {job.delivery && (
        <div className="text-[10px] text-muted-foreground border-t pt-2">
          投递：{job.delivery.mode ?? '—'} / {job.delivery.channel ?? '—'}
          {job.delivery.to != null && job.delivery.to !== '' && ` → ${job.delivery.to}`}
        </div>
      )}
    </div>
  )
}

export default function TaskBoard() {
  const navigate = useNavigate()
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const [sessions, setSessions] = useState<GatewaySession[]>([])
  const [cronJobs, setCronJobs] = useState<CronJob[]>([])
  const [agentOptions, setAgentOptions] = useState<AgentOption[]>([{ id: 'main', label: '主 Agent（main）' }])
  const interventionDraft = usePanelInterventionsStore((s) => s.map)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sessionView, setSessionView] = useState<'kanban' | 'list'>('kanban')
  const [highlightedSessionKey, setHighlightedSessionKey] = useState<string | null>(null)
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all')
  const [reviewOriginFilter, setReviewOriginFilter] = useState<ReviewOriginFilter>('all')
  const [reviewSearch, setReviewSearch] = useState('')
  const [reviewActivityWindow, setReviewActivityWindow] = useState<ReviewActivityWindow>('7d')
  const [dispatchTarget, setDispatchTarget] = useState('main')
  const [dispatchTitle, setDispatchTitle] = useState('')
  const [dispatchMessage, setDispatchMessage] = useState('')
  const [dispatching, setDispatching] = useState(false)
  const [dispatchFeedback, setDispatchFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const mutationsBlocked = readOnly || !allowMutations
  const mutationBlockedText = readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作'

  const refetchData = useCallback(async () => {
    const [sRes, cRes, aRes] = await Promise.all([
      api.sessions(),
      api.cronList(),
      api.agents().catch(() => null),
    ])
    const s = sRes as { ok?: boolean; error?: string }
    const c = cRes as { ok?: boolean; error?: string }
    if (s.ok === false) throw new Error(s.error || '加载会话失败')
    if (c.ok === false) throw new Error(c.error || '加载定时任务失败')
    setSessions(extractSessions(sRes))
    setCronJobs(extractCronJobs(cRes))
    setAgentOptions(extractAgentOptions(aRes))
  }, [])

  const refreshAfterOp = useCallback(async () => {
    try {
      setError(null)
      await refetchData()
    } catch (e) {
      setError(e instanceof Error ? e.message : '刷新失败')
    }
  }, [refetchData])

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      await Promise.all([refetchData(), usePanelInterventionsStore.getState().hydrate()])
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
      setSessions([])
      setCronJobs([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const runningCount = useMemo(
    () => sessions.filter((s) => mapSessionStatus(s.status) === 'in_progress').length,
    [sessions],
  )
  const completedCount = useMemo(() => sessions.filter((s) => (s.status ?? '').toLowerCase() === 'done').length, [sessions])
  const activeCronCount = useMemo(() => cronJobs.filter((j) => j.enabled).length, [cronJobs])
  const reviewQueue = useMemo<ReviewQueueItem[]>(() => {
    const items: ReviewQueueItem[] = []
    for (const session of sessions) {
      const record = interventionDraft[session.key] ?? null
      const suggestion = inferInterventionSuggestion(session as InterventionSessionLike, { isMainSession: isMainSession(session) })
      if (record || suggestion) {
        items.push({ session, record, suggestion })
      }
    }
    return items.sort((a, b) => {
      const aPriority = a.record ? 0 : a.suggestion?.status === 'pending_review' ? 1 : 2
      const bPriority = b.record ? 0 : b.suggestion?.status === 'pending_review' ? 1 : 2
      if (aPriority !== bPriority) return aPriority - bPriority
      const aTime = a.record?.updatedAt ?? a.session.updatedAt ?? 0
      const bTime = b.record?.updatedAt ?? b.session.updatedAt ?? 0
      return bTime - aTime
    })
  }, [interventionDraft, sessions])
  const reviewPendingCount = useMemo(
    () => reviewQueue.filter((item) => (item.record?.status ?? item.suggestion?.status) === 'pending_review').length,
    [reviewQueue],
  )
  const reviewCounts = useMemo(
    () => ({
      all: reviewQueue.length,
      pending_review: reviewQueue.filter((item) => (item.record?.status ?? item.suggestion?.status) === 'pending_review').length,
      approved: reviewQueue.filter((item) => (item.record?.status ?? item.suggestion?.status) === 'approved').length,
      rejected: reviewQueue.filter((item) => (item.record?.status ?? item.suggestion?.status) === 'rejected').length,
      on_hold: reviewQueue.filter((item) => (item.record?.status ?? item.suggestion?.status) === 'on_hold').length,
      manual: reviewQueue.filter((item) => item.record != null).length,
      suggested: reviewQueue.filter((item) => item.record == null && item.suggestion != null).length,
      withFollowup: reviewQueue.filter((item) => Boolean(item.record?.followupSessionKey)).length,
    }),
    [reviewQueue],
  )
  const filteredReviewQueue = useMemo(() => {
    const keyword = reviewSearch.trim().toLowerCase()
    return reviewQueue.filter((item) => {
      const status = item.record?.status ?? item.suggestion?.status ?? 'pending_review'
      if (reviewFilter !== 'all' && status !== reviewFilter) return false
      if (reviewOriginFilter === 'manual' && item.record == null) return false
      if (reviewOriginFilter === 'suggested' && !(item.record == null && item.suggestion != null)) return false
      if (!keyword) return true
      const haystacks = [
        item.session.key,
        item.session.displayName ?? '',
        item.session.label ?? '',
        item.record?.note ?? '',
        item.suggestion?.reason ?? '',
        item.record?.followupSessionKey ?? '',
        item.record?.followupAgentId ?? '',
      ]
      return haystacks.some((entry) => entry.toLowerCase().includes(keyword))
    })
  }, [reviewFilter, reviewOriginFilter, reviewQueue, reviewSearch])
  const reviewActivityItems = useMemo<ReviewActivityItem[]>(() => {
    const titleByKey = new Map(
      reviewQueue
        .filter((item) => item.record)
        .map((item) => [item.session.key, item.session.displayName || item.session.label || item.session.key]),
    )
    const records = reviewQueue.flatMap((item) => (item.record ? [item.record] : []))
    return buildInterventionActivityItems(records, titleByKey)
  }, [reviewQueue])
  const filteredReviewActivityItems = useMemo(() => {
    const now = Date.now()
    const minTs =
      reviewActivityWindow === '24h'
        ? now - 24 * 60 * 60 * 1000
        : reviewActivityWindow === '7d'
          ? now - 7 * 24 * 60 * 60 * 1000
          : 0
    return reviewActivityItems.filter((item) => item.changedAt >= minTs).slice(0, 12)
  }, [reviewActivityItems, reviewActivityWindow])

  const sessionColumns = useMemo(
    () => [
      {
        key: 'idle' as const,
        title: '待处理',
        desc: '尚未进入执行或当前处于空闲状态',
        items: sessions.filter((s) => mapSessionStatus(s.status) === 'idle'),
      },
      {
        key: 'in_progress' as const,
        title: '进行中',
        desc: '正在处理中的任务会话',
        items: sessions.filter((s) => mapSessionStatus(s.status) === 'in_progress'),
      },
      {
        key: 'done' as const,
        title: '已完成',
        desc: '最近已结束的会话',
        items: sessions.filter((s) => mapSessionStatus(s.status) === 'done'),
      },
      {
        key: 'error' as const,
        title: '异常',
        desc: '需要人工关注的失败会话',
        items: sessions.filter((s) => mapSessionStatus(s.status) === 'error'),
      },
    ],
    [sessions],
  )
  const selectedDispatchTarget = useMemo(
    () => agentOptions.find((item) => item.id === dispatchTarget) ?? agentOptions[0] ?? { id: 'main', label: '主 Agent（main）' },
    [agentOptions, dispatchTarget],
  )

  const dispatchTaskToAgent = useCallback(async (params: {
    agentId: string
    title?: string
    content: string
  }) => {
    if (mutationsBlocked) throw new Error(mutationBlockedText)
    const agentId = params.agentId.trim() || 'main'
    const content = params.content.trim()
    if (!content) throw new Error('请输入任务内容')
    const key = buildTaskSessionKey(agentId)
    const message = params.title?.trim()
      ? `任务标题：${params.title.trim()}\n\n${content}`
      : content
    const createRes = (await api.sessionCreate(key)) as { ok?: boolean; error?: string }
    if (createRes.ok === false) throw new Error(createRes.error || '创建任务会话失败')
    const sendRes = (await api.sessionSend(key, message)) as { ok?: boolean; error?: string }
    if (sendRes.ok === false) throw new Error(sendRes.error || '发送任务失败')
    await refreshAfterOp()
    return key
  }, [mutationBlockedText, mutationsBlocked, refreshAfterOp])

  const handleDispatchTask = async () => {
    setDispatching(true)
    setDispatchFeedback(null)
    try {
      await dispatchTaskToAgent({
        agentId: dispatchTarget,
        title: dispatchTitle,
        content: dispatchMessage,
      })
      setDispatchTitle('')
      setDispatchMessage('')
      setDispatchFeedback({
        type: 'success',
        text: `已向 ${selectedDispatchTarget.label} 派发任务`,
      })
    } catch (e) {
      setDispatchFeedback({
        type: 'error',
        text: e instanceof Error ? e.message : '派发任务失败',
      })
    } finally {
      setDispatching(false)
    }
  }

  const handleSaveIntervention = async (
    sessionKey: string,
    status: InterventionStatus,
    note: string,
    noteSyncedAt?: number,
    patch?: InterventionFollowupPatch,
  ) => {
    if (mutationsBlocked) throw new Error(mutationBlockedText)
    const prev = usePanelInterventionsStore.getState().map[sessionKey]
    const record: SessionInterventionRecord = {
      ...prev,
      sessionKey,
      status,
      note,
      updatedAt: Date.now(),
      noteSyncedAt,
      ...patch,
    }
    await usePanelInterventionsStore.getState().upsert(record)
  }

  const handleClearIntervention = async (sessionKey: string) => {
    if (mutationsBlocked) throw new Error(mutationBlockedText)
    await usePanelInterventionsStore.getState().remove(sessionKey)
  }

  const handleSyncInterventionMessage = async (sessionKey: string, message: string) => {
    if (mutationsBlocked) throw new Error(mutationBlockedText)
    const res = (await api.sessionSend(sessionKey, message)) as { ok?: boolean; error?: string }
    if (res.ok === false) throw new Error(res.error || '写回失败')
    await refreshAfterOp()
  }

  const handleCreateFollowupTask = useCallback(async (params: {
    sourceSession: GatewaySession
    targetAgentId: string
    status: InterventionStatus
    note: string
  }) => {
    return dispatchTaskToAgent({
      agentId: params.targetAgentId,
      title: `续办：${params.sourceSession.displayName || params.sourceSession.label || params.sourceSession.key}`,
      content: buildInterventionFollowupMessage({
        sourceSession: params.sourceSession,
        status: params.status,
        note: params.note,
      }),
    })
  }, [dispatchTaskToAgent])

  const handleFocusSession = useCallback((sessionKey: string) => {
    setSessionView('list')
    setHighlightedSessionKey(sessionKey)
    window.setTimeout(() => {
      const el = document.getElementById(`task-session-${encodeURIComponent(sessionKey)}`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    window.setTimeout(() => {
      setHighlightedSessionKey((current) => (current === sessionKey ? null : current))
    }, 5000)
  }, [])

  const handleOpenCollaboration = useCallback((
    sessionKey: string,
    tab: 'messages' | 'timeline' | 'handoff' | 'topology' = 'timeline',
  ) => {
    const params = new URLSearchParams()
    params.set('tab', tab)
    params.set('sessionKey', sessionKey)
    params.set('highlightSession', sessionKey)
    navigate(`/collaboration?${params.toString()}`)
  }, [navigate])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">任务看板</h1>
          <p className="text-sm text-muted-foreground mt-1">网关会话与定时任务一览</p>
        </div>
        <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn('w-4 h-4 mr-2', loading && 'animate-spin')} />
          刷新
        </Button>
      </div>

      <PanelAuditStrip
        scope="session"
        label="本会话删除、重置、派单消息等操作的审计摘要；关闭后仍可在协作页事件流中查看后续推送。"
      />
      <PanelAuditStrip
        scope="cron"
        label="定时任务增删改、触发运行等操作的审计摘要；关闭后仍可在协作页事件流中查看后续推送。"
      />
      <PanelAuditStrip
        scope="intervention"
        label="人工介入记录保存、清除等操作的审计摘要；关闭后仍可在协作页事件流中查看后续推送。"
      />

      {error && (
        <div
          className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-800 dark:text-rose-200"
          role="alert"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <LayoutList className="w-5 h-5 text-violet-500" />
            <div>
              <p className="text-xl font-bold">{loading ? '—' : sessions.length}</p>
              <p className="text-xs text-muted-foreground">总会话数</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-blue-500" />
            <div>
              <p className="text-xl font-bold">{loading ? '—' : runningCount}</p>
              <p className="text-xs text-muted-foreground">进行中会话</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
            <div>
              <p className="text-xl font-bold">{loading ? '—' : completedCount}</p>
              <p className="text-xs text-muted-foreground">已完成会话</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <AlarmClock className="w-5 h-5 text-amber-500" />
            <div>
              <p className="text-xl font-bold">{loading ? '—' : activeCronCount}</p>
              <p className="text-xs text-muted-foreground">启用中的定时任务</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-rose-500" />
            <div>
              <p className="text-xl font-bold">{loading ? '—' : reviewPendingCount}</p>
              <p className="text-xs text-muted-foreground">待人工审批</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="sessions" className="w-full">
        <TabsList className="grid w-full max-w-md grid-cols-2 h-auto">
          <TabsTrigger value="sessions" className="gap-2">
            <LayoutList className="w-4 h-4" />
            会话列表
          </TabsTrigger>
          <TabsTrigger value="cron" className="gap-2">
            <AlarmClock className="w-4 h-4" />
            定时任务
          </TabsTrigger>
        </TabsList>

        <TabsContent value="sessions" className="mt-4 space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <CardTitle className="text-base">人工介入队列</CardTitle>
                <Badge variant="secondary" className="text-[10px]">面板 Node 持久化</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                推断与操作建议仍在浏览器侧生成；一旦确认状态或备注，将写入面板后端 JSON 文件并可通过审计日志追踪。
                首次连接成功且服务端无数据时，会自动把旧版浏览器本地草稿迁移到服务端。多标签页会通过 WebSocket 触发刷新。
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
                <div className="rounded-lg border bg-muted/20 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">全部</p>
                  <p className="text-lg font-semibold">{reviewCounts.all}</p>
                </div>
                <div className="rounded-lg border bg-rose-500/5 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">待审批</p>
                  <p className="text-lg font-semibold">{reviewCounts.pending_review}</p>
                </div>
                <div className="rounded-lg border bg-emerald-500/5 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">已批准</p>
                  <p className="text-lg font-semibold">{reviewCounts.approved}</p>
                </div>
                <div className="rounded-lg border bg-rose-500/5 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">已拒绝</p>
                  <p className="text-lg font-semibold">{reviewCounts.rejected}</p>
                </div>
                <div className="rounded-lg border bg-amber-500/5 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">已挂起</p>
                  <p className="text-lg font-semibold">{reviewCounts.on_hold}</p>
                </div>
                <div className="rounded-lg border bg-primary/5 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">人工标记</p>
                  <p className="text-lg font-semibold">{reviewCounts.manual}</p>
                </div>
                <div className="rounded-lg border bg-secondary/50 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">系统推断</p>
                  <p className="text-lg font-semibold">{reviewCounts.suggested}</p>
                </div>
                <div className="rounded-lg border bg-violet-500/5 px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">已续办</p>
                  <p className="text-lg font-semibold">{reviewCounts.withFollowup}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_220px_220px] gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">搜索介入记录</label>
                  <input
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
                    value={reviewSearch}
                    onChange={(e) => setReviewSearch(e.target.value)}
                    placeholder="搜索会话键、标题、备注、续办会话..."
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">状态筛选</label>
                  <select
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
                    value={reviewFilter}
                    onChange={(e) => setReviewFilter(e.target.value as ReviewFilter)}
                  >
                    <option value="all">全部状态</option>
                    <option value="pending_review">待审批</option>
                    <option value="approved">已批准</option>
                    <option value="rejected">已拒绝</option>
                    <option value="on_hold">已挂起</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">来源筛选</label>
                  <select
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
                    value={reviewOriginFilter}
                    onChange={(e) => setReviewOriginFilter(e.target.value as ReviewOriginFilter)}
                  >
                    <option value="all">全部来源</option>
                    <option value="manual">人工标记</option>
                    <option value="suggested">系统推断</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-muted-foreground">
                <span>
                  当前展示 {filteredReviewQueue.length} / {reviewQueue.length} 条介入记录
                </span>
                {(reviewFilter !== 'all' || reviewOriginFilter !== 'all' || reviewSearch.trim()) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] px-2"
                    onClick={() => {
                      setReviewFilter('all')
                      setReviewOriginFilter('all')
                      setReviewSearch('')
                    }}
                  >
                    清空筛选
                  </Button>
                ) : null}
              </div>

              <div className="rounded-xl border bg-muted/15 p-3 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-sm font-semibold">最近介入活动</p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      回看最近的人工标记、写回与续办动作；活动源来自当前面板保存的介入草稿记录
                    </p>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant={reviewActivityWindow === '24h' ? 'default' : 'outline'}
                      size="sm"
                      className="h-7 text-[11px] px-2"
                      onClick={() => setReviewActivityWindow('24h')}
                    >
                      24 小时
                    </Button>
                    <Button
                      type="button"
                      variant={reviewActivityWindow === '7d' ? 'default' : 'outline'}
                      size="sm"
                      className="h-7 text-[11px] px-2"
                      onClick={() => setReviewActivityWindow('7d')}
                    >
                      7 天
                    </Button>
                    <Button
                      type="button"
                      variant={reviewActivityWindow === 'all' ? 'default' : 'outline'}
                      size="sm"
                      className="h-7 text-[11px] px-2"
                      onClick={() => setReviewActivityWindow('all')}
                    >
                      全部
                    </Button>
                  </div>
                </div>

                {filteredReviewActivityItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground bg-background/70">
                    当前时间窗口内没有新的介入活动
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredReviewActivityItems.map((activity) => (
                      <div key={activity.id} className="rounded-lg border bg-background/80 px-3 py-3">
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-medium truncate">{activity.title}</p>
                              <Badge variant="secondary" className="text-[10px]">
                                {activity.kind === 'status'
                                  ? '状态更新'
                                  : activity.kind === 'sync'
                                    ? '写回会话'
                                    : '续办任务'}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1 break-all">{activity.summary}</p>
                            <p className="text-[11px] text-muted-foreground mt-1">{formatTs(activity.changedAt)}</p>
                          </div>
                          <div className="flex gap-2 flex-wrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-[11px] px-2"
                              onClick={() => handleFocusSession(activity.followupSessionKey ?? activity.sessionKey)}
                            >
                              定位会话
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-[11px] px-2"
                              onClick={() => handleOpenCollaboration(activity.followupSessionKey ?? activity.sessionKey, 'timeline')}
                            >
                              协作页查看
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {reviewQueue.length === 0 ? (
                <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                  当前没有需要人工介入的会话
                </div>
              ) : filteredReviewQueue.length === 0 ? (
                <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                  当前筛选条件下没有匹配的介入记录
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {filteredReviewQueue.map((item) => (
                    <ReviewQueueItemCard
                      key={`review:${item.session.key}`}
                      item={item}
                      agentOptions={agentOptions}
                      onSaveLocal={handleSaveIntervention}
                      onClearLocal={handleClearIntervention}
                      onSyncMessage={handleSyncInterventionMessage}
                      onCreateFollowupTask={handleCreateFollowupTask}
                      onFocusSession={handleFocusSession}
                      onOpenCollaboration={handleOpenCollaboration}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">手动派单</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">目标 Agent</label>
                  <select
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
                    value={dispatchTarget}
                    onChange={(e) => setDispatchTarget(e.target.value)}
                    disabled={dispatching || loading}
                  >
                    {agentOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">任务标题（可选）</label>
                  <input
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
                    value={dispatchTitle}
                    onChange={(e) => setDispatchTitle(e.target.value)}
                    placeholder="例如：检查当前阻塞任务"
                    disabled={dispatching || loading}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">任务内容</label>
                <textarea
                  className="w-full min-h-28 p-3 rounded-lg border bg-background text-sm resize-y outline-none"
                  value={dispatchMessage}
                  onChange={(e) => setDispatchMessage(e.target.value)}
                  placeholder="输入要派发给目标 Agent 的任务说明..."
                  disabled={dispatching || loading}
                />
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-[11px] text-muted-foreground">
                  将创建新的面板任务会话，并通过 `sessions.send` 派发给目标 Agent。
                </p>
                <Button onClick={() => void handleDispatchTask()} disabled={dispatching || loading || !dispatchMessage.trim() || mutationsBlocked}>
                  {dispatching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <SendHorizonal className="w-4 h-4 mr-2" />}
                  派发任务
                </Button>
              </div>
              {dispatchFeedback ? (
                <div
                  className={cn(
                    'rounded-lg border px-3 py-2 text-sm',
                    dispatchFeedback.type === 'success'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
                  )}
                >
                  {dispatchFeedback.text}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <CardTitle className="text-base">会话</CardTitle>
                <div className="flex gap-2 flex-wrap">
                  <Button
                    variant={sessionView === 'kanban' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setSessionView('kanban')}
                  >
                    状态看板
                  </Button>
                  <Button
                    variant={sessionView === 'list' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setSessionView('list')}
                  >
                    列表视图
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground">
                  <Loader2 className="w-8 h-8 animate-spin" />
                  <span className="text-sm">加载会话中…</span>
                </div>
              ) : sessions.length === 0 ? (
                <div className="flex items-center justify-center h-32 rounded-lg border border-dashed text-sm text-muted-foreground">
                  暂无会话数据
                </div>
              ) : sessionView === 'kanban' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {sessionColumns.map((column) => (
                    <div key={column.key} className="rounded-xl border bg-muted/20 p-3 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">{column.title}</p>
                          <p className="text-[11px] text-muted-foreground mt-1">{column.desc}</p>
                        </div>
                        <Badge variant="secondary" className="text-[10px] shrink-0">
                          {column.items.length}
                        </Badge>
                      </div>
                      {column.items.length === 0 ? (
                        <div className="rounded-lg border border-dashed bg-background/70 py-6 text-center text-xs text-muted-foreground">
                          当前无会话
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {column.items.map((s) => (
                            <SessionCard
                              key={s.key || s.sessionId || JSON.stringify(s)}
                              session={s}
                              intervention={interventionDraft[s.key] ?? null}
                              suggestion={inferInterventionSuggestion(s as InterventionSessionLike, { isMainSession: isMainSession(s) })}
                              highlighted={highlightedSessionKey === s.key}
                              onRefetch={refreshAfterOp}
                              mutationBlocked={mutationsBlocked}
                              mutationBlockedText={mutationBlockedText}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {sessions.map((s) => (
                    <SessionCard
                      key={s.key || s.sessionId || JSON.stringify(s)}
                      session={s}
                      intervention={interventionDraft[s.key] ?? null}
                      suggestion={inferInterventionSuggestion(s as InterventionSessionLike, { isMainSession: isMainSession(s) })}
                      highlighted={highlightedSessionKey === s.key}
                      onRefetch={refreshAfterOp}
                      mutationBlocked={mutationsBlocked}
                      mutationBlockedText={mutationBlockedText}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cron" className="mt-4 space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">定时任务</CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground">
                  <Loader2 className="w-8 h-8 animate-spin" />
                  <span className="text-sm">加载定时任务中…</span>
                </div>
              ) : cronJobs.length === 0 ? (
                <div className="flex items-center justify-center h-32 rounded-lg border border-dashed text-sm text-muted-foreground">
                  暂无定时任务
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {cronJobs.map((job) => (
                    <CronJobCard
                      key={job.id}
                      job={job}
                      onRefetch={refreshAfterOp}
                      mutationBlocked={mutationsBlocked}
                      mutationBlockedText={mutationBlockedText}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
