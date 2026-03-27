import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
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
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'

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

function useDismissOnOutsideClick(active: boolean, onDismiss: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!active) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      onDismiss()
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [active, onDismiss])
  return ref
}

function SessionCard({
  session,
  onRefetch,
}: {
  session: GatewaySession
  onRefetch: () => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [resetConfirm, setResetConfirm] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const dismissConfirms = useCallback(() => {
    setResetConfirm(false)
    setDeleteConfirm(false)
  }, [])

  const confirmActive = resetConfirm || deleteConfirm
  const actionsRef = useDismissOnOutsideClick(confirmActive, dismissConfirms)

  const ui = mapSessionStatus(session.status)
  const style = sessionStatusStyle(ui)
  const StatusIcon = style.icon
  const title = session.displayName || session.label || session.key
  const modelStr = [session.modelProvider, session.model].filter(Boolean).join(' · ') || '—'
  const main = isMainSession(session)
  const sessionKey = session.key

  const handleResetClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    setActionError(null)
    if (!sessionKey) {
      setActionError('缺少会话键')
      return
    }
    if (!resetConfirm) {
      setDeleteConfirm(false)
      setResetConfirm(true)
      return
    }
    setResetLoading(true)
    try {
      const res = (await api.sessionReset(sessionKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '重置失败')
      setResetConfirm(false)
      await onRefetch()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '重置失败')
    } finally {
      setResetLoading(false)
    }
  }

  const handleDeleteClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    setActionError(null)
    if (!sessionKey) {
      setActionError('缺少会话键')
      return
    }
    if (!deleteConfirm) {
      setResetConfirm(false)
      setDeleteConfirm(true)
      return
    }
    setDeleteLoading(true)
    try {
      const res = (await api.sessionDelete(sessionKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '删除失败')
      setDeleteConfirm(false)
      await onRefetch()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败')
    } finally {
      setDeleteLoading(false)
    }
  }

  return (
    <div
      className="p-3 rounded-lg border bg-card hover:shadow-sm transition-all cursor-pointer"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <Badge variant="outline" className={cn('text-[10px] px-1.5 py-0', style.badge)}>
              <StatusIcon className={cn('w-3 h-3 mr-0.5', ui === 'in_progress' && 'animate-spin')} />
              {sessionStatusLabel(ui)}
            </Badge>
            <h4 className="text-sm font-medium truncate">{title}</h4>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
            <Bot className="w-3 h-3 shrink-0" />
            <span className="truncate">{modelStr}</span>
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
        <div className="flex justify-between text-[11px]">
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
        ref={actionsRef}
        className="mt-2 flex flex-wrap items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-[11px] px-2"
          disabled={resetLoading || deleteLoading || !sessionKey}
          onClick={handleResetClick}
        >
          {resetLoading ? (
            <>
              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
              重置中…
            </>
          ) : resetConfirm ? (
            '确认？'
          ) : (
            '重置'
          )}
        </Button>
        {!main && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px] px-2 text-rose-700 border-rose-500/30 hover:bg-rose-500/10 dark:text-rose-400"
            disabled={resetLoading || deleteLoading || !sessionKey}
            onClick={handleDeleteClick}
          >
            {deleteLoading ? (
              <>
                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                删除中…
              </>
            ) : deleteConfirm ? (
              '确认？'
            ) : (
              '删除'
            )}
          </Button>
        )}
        {actionError && (
          <span className="text-[11px] text-rose-600 dark:text-rose-400 w-full sm:w-auto">{actionError}</span>
        )}
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t space-y-1.5 text-[11px]">
          <p className="font-medium text-muted-foreground">详情</p>
          <div className="grid gap-1 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">会话键</span>
              <span className="font-mono text-[10px] truncate max-w-[65%] text-right">{session.key}</span>
            </div>
            {session.sessionId && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">sessionId</span>
                <span className="font-mono text-[10px] truncate max-w-[65%] text-right">{session.sessionId}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">更新于</span>
              <span>{formatTs(session.updatedAt)}</span>
            </div>
            {session.startedAt != null && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">开始</span>
                <span>{formatTs(session.startedAt)}</span>
              </div>
            )}
            {session.endedAt != null && (
              <div className="flex justify-between gap-2">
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

function CronJobCard({ job, onRefetch }: { job: CronJob; onRefetch: () => Promise<void> }) {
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
    setRunLoading(true)
    setFeedback(null)
    try {
      const res = (await api.cronRun(job.id)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '执行失败')
      await onRefetch()
      showFeedback('ok', '已触发执行')
    } catch (e) {
      showFeedback('err', e instanceof Error ? e.message : '执行失败')
    } finally {
      setRunLoading(false)
    }
  }

  const handleToggle = async () => {
    setToggleLoading(true)
    setFeedback(null)
    try {
      const next = !job.enabled
      const res = (await api.cronUpdate(job.id, { enabled: next })) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '更新失败')
      await onRefetch()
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

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-[11px] px-2"
          disabled={runLoading || toggleLoading}
          onClick={() => void handleRun()}
        >
          {runLoading ? (
            <>
              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
              执行中…
            </>
          ) : (
            '立即执行'
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-[11px] px-2"
          disabled={runLoading || toggleLoading}
          onClick={() => void handleToggle()}
        >
          {toggleLoading ? (
            <>
              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
              更新中…
            </>
          ) : job.enabled ? (
            '停用'
          ) : (
            '启用'
          )}
        </Button>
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
  const [sessions, setSessions] = useState<GatewaySession[]>([])
  const [cronJobs, setCronJobs] = useState<CronJob[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetchData = useCallback(async () => {
    const [sRes, cRes] = await Promise.all([api.sessions(), api.cronList()])
    const s = sRes as { ok?: boolean; error?: string }
    const c = cRes as { ok?: boolean; error?: string }
    if (s.ok === false) throw new Error(s.error || '加载会话失败')
    if (c.ok === false) throw new Error(c.error || '加载定时任务失败')
    setSessions(extractSessions(sRes))
    setCronJobs(extractCronJobs(cRes))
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
      await refetchData()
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">任务看板</h1>
          <p className="text-sm text-muted-foreground mt-1">网关会话与定时任务一览</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn('w-4 h-4 mr-2', loading && 'animate-spin')} />
          刷新
        </Button>
      </div>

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
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
      </div>

      <Tabs defaultValue="sessions" className="w-full">
        <TabsList className="grid w-full max-w-md grid-cols-2">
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
              <CardTitle className="text-base">会话</CardTitle>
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
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {sessions.map((s) => (
                    <SessionCard
                      key={s.key || s.sessionId || JSON.stringify(s)}
                      session={s}
                      onRefetch={refreshAfterOp}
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
                    <CronJobCard key={job.id} job={job} onRefetch={refreshAfterOp} />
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
