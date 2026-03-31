import { useEffect, useMemo, useState } from 'react'
import {
  Activity, Bot, Cpu, HardDrive, RefreshCw, Power, AlertTriangle,
  TrendingUp, TrendingDown, Zap, CheckCircle2, Clock, ArrowUpRight,
  CircleDollarSign, Wifi, WifiOff, ShieldAlert, Radio, Loader2, Stethoscope,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import type { UsagePayload } from '@/lib/usage-types'
import {
  buildInterventionActivityItems,
  buildInterventionRecordCounts,
} from '@/lib/interventions'
import { useGatewayStore } from '@/stores/gateway'
import { usePanelInterventionsStore } from '@/stores/panel-interventions'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { Link } from 'react-router-dom'

interface DashboardSessionRow {
  key: string
  label?: string
  displayName?: string
  status?: string
  runtimeMs?: number
}

interface DashboardSessionsSummary {
  count: number
  recent: DashboardSessionRow[]
}

function extractDashboardSessionRows(snapshot: unknown): DashboardSessionRow[] {
  if (!snapshot || typeof snapshot !== 'object') return []
  const root = snapshot as Record<string, unknown>
  if (Array.isArray(root.recent)) return root.recent as DashboardSessionRow[]
  return []
}

function normalizeDashboardSessionsPayload(payload: unknown): DashboardSessionsSummary {
  if (!payload || typeof payload !== 'object') return { count: 0, recent: [] }
  const root = payload as Record<string, unknown>
  const data =
    root.ok === true && root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root

  const sessionsRaw =
    Array.isArray(data.sessions)
      ? data.sessions
      : Array.isArray(data.recent)
        ? data.recent
        : []
  const recent = sessionsRaw.filter(
    (item): item is DashboardSessionRow => item != null && typeof item === 'object' && 'key' in item,
  )

  const count =
    typeof data.count === 'number'
      ? data.count
      : recent.length

  return { count, recent }
}

function resolveDashboardAgentId(sessionKey: string): string | null {
  const parts = sessionKey.split(':')
  if (parts[0] !== 'agent' || parts.length < 2) return null
  return parts[1] || null
}

function isRunningStatus(status: string | undefined): boolean {
  const x = (status ?? '').toLowerCase()
  return x === 'running' || x === 'working' || x === 'active'
}

function isErrorStatus(status: string | undefined): boolean {
  const x = (status ?? '').toLowerCase()
  return x === 'error' || x === 'failed'
}

function dashboardAgentId(agent: Record<string, unknown>): string {
  return String(agent.agentId ?? agent.id ?? '').trim()
}

function StatCard({ icon: Icon, label, value, sub, trend, color }: {
  icon: React.ElementType; label: string; value: string; sub?: string; trend?: 'up' | 'down'; color: string
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-2xl font-bold">{value}</p>
            {sub && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                {trend === 'up' && <TrendingUp className="w-3 h-3 text-emerald-500" />}
                {trend === 'down' && <TrendingDown className="w-3 h-3 text-rose-500" />}
                {sub}
              </p>
            )}
          </div>
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${color}`}>
            <Icon className="w-5 h-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function ResourceGauge({ label, value, max, unit, color }: {
  label: string; value: number; max: number; unit: string; color: string
}) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium">{value}{unit} / {max}{unit}</span>
      </div>
      <Progress value={pct} indicatorClassName={color} />
      <p className="text-xs text-muted-foreground text-right">{pct}%</p>
    </div>
  )
}

function formatUptime(ms: number): string {
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}天 ${h}小时 ${m}分`
  if (h > 0) return `${h}小时 ${m}分`
  return `${m}分`
}

export default function Dashboard() {
  const {
    connected, hasScopes, pairingStatus,
    gatewayData, agents, channels, channelOrder, channelLabels,
    systemResources, updateAvailable, presence,
    loading, refresh,
  } = useGatewayStore()

  const [upgradeLoading, setUpgradeLoading] = useState(false)
  const [upgradeFeedback, setUpgradeFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [tokenSummary, setTokenSummary] = useState<{
    loading: boolean
    totalTokens: number
    totalCost: number
    topAgent: string
    topAgentTokens: number
    modelCount: number
    sessionCount: number
    error: string | null
  }>({
    loading: true,
    totalTokens: 0,
    totalCost: 0,
    topAgent: '—',
    topAgentTokens: 0,
    modelCount: 0,
    sessionCount: 0,
    error: null,
  })
  const [controlActions, setControlActions] = useState<
    Array<{
      key: string
      label: string
      description: string
      available: boolean
      matchedMethod: string | null
      reason: string
    }>
  >([])
  const [controlActionsLoading, setControlActionsLoading] = useState(true)
  const [controlActionBusy, setControlActionBusy] = useState<string | null>(null)
  const [controlActionFeedback, setControlActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const interventionDraft = usePanelInterventionsStore((s) => s.map)
  const [dashboardSessions, setDashboardSessions] = useState<DashboardSessionsSummary>({ count: 0, recent: [] })

  const loadDashboardSessions = async () => {
    try {
      const res = await api.sessions()
      setDashboardSessions(normalizeDashboardSessionsPayload(res))
    } catch {
      setDashboardSessions({ count: 0, recent: [] })
    }
  }

  const handleRefresh = async () => {
    await Promise.all([refresh(), loadDashboardSessions()])
  }

  useEffect(() => {
    void handleRefresh()
  }, [])

  useEffect(() => {
    void usePanelInterventionsStore.getState().hydrate()
    const refresh = () => {
      void usePanelInterventionsStore.getState().hydrate()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        setControlActionsLoading(true)
        const res = await api.systemActions() as {
          ok?: boolean
          data?: {
            actions?: Array<{
              key: string
              label: string
              description: string
              available: boolean
              matchedMethod: string | null
              reason: string
            }>
          }
        }
        if (cancelled) return
        setControlActions(res.data?.actions ?? [])
      } catch {
        if (!cancelled) setControlActions([])
      } finally {
        if (!cancelled) setControlActionsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [connected])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        setTokenSummary((prev) => ({ ...prev, loading: true, error: null }))
        const usage = await api.usage() as UsagePayload
        if (cancelled) return
        const sessionsList = usage.sessions
        const byAgent = new Map<string, number>()
        const modelSet = new Set<string>()
        let totalTokens = 0
        let totalCost = 0
        for (const session of sessionsList) {
          const tokens = session.usage?.totalTokens ?? 0
          const cost = session.usage?.totalCost ?? 0
          totalTokens += tokens
          totalCost += cost
          const agentName = session.label?.trim() || session.key.split(':').slice(-2).join(' · ') || session.key
          byAgent.set(agentName, (byAgent.get(agentName) ?? 0) + tokens)
          for (const model of session.usage?.modelUsage ?? []) {
            modelSet.add(`${model.provider}/${model.model}`)
          }
        }
        const topAgentEntry = [...byAgent.entries()].sort((a, b) => b[1] - a[1])[0]
        setTokenSummary({
          loading: false,
          totalTokens,
          totalCost,
          topAgent: topAgentEntry?.[0] ?? '—',
          topAgentTokens: topAgentEntry?.[1] ?? 0,
          modelCount: modelSet.size,
          sessionCount: sessionsList.length,
          error: null,
        })
      } catch (e) {
        if (!cancelled) {
          setTokenSummary((prev) => ({
            ...prev,
            loading: false,
            error: e instanceof Error ? e.message : '加载失败',
          }))
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const version = gatewayData?.version ?? updateAvailable?.currentVersion ?? '?'
  const latestVersion = updateAvailable?.latestVersion
  const uptimeMs = gatewayData?.uptimeMs ?? 0
  const res = systemResources

  const handleGatewayUpgrade = async () => {
    if (!latestVersion) return
    if (readOnly || !allowMutations) {
      setUpgradeFeedback({
        type: 'error',
        text: readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作',
      })
      return
    }
    setUpgradeLoading(true)
    setUpgradeFeedback(null)
    try {
      const res = (await api.updateRun()) as { ok?: boolean; error?: string }
      if (res.ok) {
        setUpgradeFeedback({ type: 'success', text: '升级任务已触发' })
        window.setTimeout(() => setUpgradeFeedback(null), 4000)
        await Promise.all([refresh(), loadDashboardSessions()])
      } else {
        setUpgradeFeedback({ type: 'error', text: res.error ?? '升级失败' })
        window.setTimeout(() => setUpgradeFeedback(null), 5000)
      }
    } catch (e) {
      setUpgradeFeedback({
        type: 'error',
        text: e instanceof Error ? e.message : '升级失败',
      })
      window.setTimeout(() => setUpgradeFeedback(null), 5000)
    } finally {
      setUpgradeLoading(false)
    }
  }

  const reloadControlActions = async () => {
    const res = await api.systemActions() as {
      ok?: boolean
      data?: {
        actions?: Array<{
          key: string
          label: string
          description: string
          available: boolean
          matchedMethod: string | null
          reason: string
        }>
      }
    }
    setControlActions(res.data?.actions ?? [])
  }

  const handleControlAction = async (actionKey: string) => {
    if (readOnly || !allowMutations) {
      setControlActionFeedback({
        type: 'error',
        text: readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作',
      })
      return
    }
    setControlActionBusy(actionKey)
    setControlActionFeedback(null)
    try {
      const res = await api.systemActionRun(actionKey) as { ok?: boolean; error?: string }
      if (!res.ok) throw new Error(res.error || '执行失败')
      setControlActionFeedback({
        type: 'success',
        text: actionKey === 'doctor' ? '诊断已触发' : '控制动作已触发',
      })
      await Promise.all([refresh(), loadDashboardSessions()])
      await reloadControlActions()
    } catch (e) {
      setControlActionFeedback({
        type: 'error',
        text: e instanceof Error ? e.message : '执行失败',
      })
    } finally {
      setControlActionBusy(null)
      window.setTimeout(() => setControlActionFeedback(null), 5000)
    }
  }

  const channelCount = channelOrder.length
  const runningChannels = Object.values(channels).filter((c: any) => c?.running).length
  const sessionCount = dashboardSessions.count
  const interventionRecords = useMemo(() => Object.values(interventionDraft), [interventionDraft])
  const sessionTitleByKey = useMemo(() => {
    const map = new Map<string, string>()
    for (const session of dashboardSessions.recent) {
      map.set(session.key, session.displayName || session.label || session.key)
    }
    return map
  }, [dashboardSessions.recent])
  const interventionCounts = useMemo(() => buildInterventionRecordCounts(interventionRecords), [interventionRecords])
  const recentInterventionActivities = useMemo(
    () => buildInterventionActivityItems(interventionRecords, sessionTitleByKey).slice(0, 5),
    [interventionRecords, sessionTitleByKey],
  )
  const recentSessions = dashboardSessions.recent
  const defaultAgent = useMemo(
    () => (agents as Array<Record<string, unknown>>).find((agent) => agent.isDefault === true) ?? null,
    [agents],
  )
  const agentStatusSummary = useMemo(() => {
    const sessionMap = new Map<string, DashboardSessionRow[]>()
    for (const session of recentSessions) {
      const agentId = resolveDashboardAgentId(session.key)
      if (!agentId) continue
      if (!sessionMap.has(agentId)) sessionMap.set(agentId, [])
      sessionMap.get(agentId)!.push(session)
    }

    let working = 0
    let idle = 0
    let error = 0

    for (const agent of agents as Array<Record<string, unknown>>) {
      const agentId = String(agent.agentId ?? agent.id ?? '')
      if (!agentId) continue
      const heartbeat = (agent.heartbeat ?? {}) as { enabled?: boolean }
      const list = sessionMap.get(agentId) ?? []
      if (list.some((item) => isErrorStatus(item.status))) {
        error += 1
      } else if (heartbeat.enabled || list.some((item) => isRunningStatus(item.status))) {
        working += 1
      } else {
        idle += 1
      }
    }

    return { working, idle, error }
  }, [agents, recentSessions])
  const pendingItems = useMemo(() => {
    const errorSessions = recentSessions.filter((item) => isErrorStatus(item.status))
    const longRunningSessions = recentSessions.filter(
      (item) => isRunningStatus(item.status) && typeof item.runtimeMs === 'number' && item.runtimeMs >= 30 * 60 * 1000,
    )
    return {
      approvals: interventionCounts.pending,
      blocked: interventionCounts.onHold,
      errorSessions,
      longRunningSessions,
    }
  }, [interventionCounts.onHold, interventionCounts.pending, recentSessions])

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">系统总览</h1>
          <p className="text-sm text-muted-foreground mt-1">OpenClaw AI 员工团队运行状态一览</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <Button variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={loading}>
            <RefreshCw className={cn("w-4 h-4 mr-2", loading && "animate-spin")} />
            刷新
          </Button>
        </div>
      </div>

      <PanelAuditStrip
        scope="control"
        label="总览快捷控制、Gateway 升级（update.run）等动作的审计摘要；关闭后仍可在协作页事件流中查看后续推送。"
      />

      {/* Pairing warning */}
      {pairingStatus === 'pending' && (
        <Card className="border-l-4 border-l-amber-500">
          <CardContent className="p-4 flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0" />
            <div>
              <p className="font-medium text-sm">设备配对等待批准</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                请在 <a href="http://192.168.1.196:18789" target="_blank" className="underline">OpenClaw Control 面板</a> 中批准设备配对以解锁全部功能。
                当前仅显示基础数据。
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Gateway status */}
      <Card className={cn("border-l-4", connected ? "border-l-emerald-500" : "border-l-rose-500")}>
        <CardContent className="p-4 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            {connected ? (
              <>
                <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
                <span className="font-medium">Gateway 运行中</span>
              </>
            ) : (
              <>
                <div className="w-3 h-3 rounded-full bg-rose-500" />
                <span className="font-medium text-rose-500">Gateway 未连接</span>
              </>
            )}
            <Badge variant="secondary">v{version}</Badge>
            {latestVersion && version !== latestVersion && (
              <>
                <Badge variant="warning">有新版本 v{latestVersion}</Badge>
                <HighRiskActionButton
                  variant="default"
                  size="sm"
                  className="h-7"
                  idleLabel={`升级到 v${latestVersion}`}
                  confirmLabel="确认触发升级"
                  busyLabel="执行中…"
                  riskLabel="影响运行态"
                  riskMeta="升级期间可能短暂不可用"
                  riskText={`再次点击将立即触发系统升级任务，目标版本为 v${latestVersion}。执行期间可能影响当前实例可用性。`}
                  icon={<ArrowUpRight className="w-3.5 h-3.5" />}
                  loading={upgradeLoading}
                  disabled={upgradeLoading || readOnly || !allowMutations}
                  onConfirm={handleGatewayUpgrade}
                />
              </>
            )}
            {upgradeFeedback && (
              <span
                className={cn(
                  'text-xs shrink-0',
                  upgradeFeedback.type === 'success' ? 'text-emerald-600' : 'text-rose-600',
                )}
              >
                {upgradeFeedback.text}
              </span>
            )}
            {hasScopes && <Badge variant="default" className="bg-emerald-600">完整权限</Badge>}
          </div>
          <div className="flex items-center gap-4 text-sm text-muted-foreground">
            {uptimeMs > 0 && (
              <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> 已运行 {formatUptime(uptimeMs)}</span>
            )}
            {presence.length > 0 && (
              <span className="flex items-center gap-1">
                <Zap className="w-3.5 h-3.5" />
                {presence[0].ip}:{gatewayData?.port ?? 18789}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={Bot}
          label="Agent 数量"
          value={`${agents.length}`}
          sub={agents.length > 0 ? `默认: ${dashboardAgentId(defaultAgent ?? {}) || '-'}` : '无 Agent'}
          color="bg-primary/10 text-primary"
        />
        <StatCard
          icon={Radio}
          label="频道"
          value={`${channelCount}`}
          sub={`${runningChannels} 运行中 · ${channelCount - runningChannels} 停止`}
          color="bg-violet-500/10 text-violet-500"
        />
        <StatCard
          icon={Activity}
          label="会话数"
          value={`${sessionCount}`}
          sub={dashboardSessions.recent[0] ? `最近: ${dashboardSessions.recent[0].key.split(':').pop()}` : ''}
          color="bg-amber-500/10 text-amber-600"
        />
        <StatCard
          icon={connected ? Wifi : WifiOff}
          label="连接状态"
          value={connected ? '在线' : '离线'}
          sub={hasScopes ? '完整权限' : pairingStatus === 'pending' ? '等待配对' : '基础模式'}
          color={connected ? "bg-emerald-500/10 text-emerald-600" : "bg-rose-500/10 text-rose-600"}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Bot className="w-4 h-4" /> 代理运行分布
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border bg-emerald-500/5 p-4">
                <p className="text-xs text-muted-foreground">工作中</p>
                <p className="text-2xl font-bold mt-1">{agentStatusSummary.working}</p>
                <p className="text-xs text-muted-foreground mt-1">含运行中会话或已启用心跳</p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">空闲</p>
                <p className="text-2xl font-bold mt-1">{agentStatusSummary.idle}</p>
                <p className="text-xs text-muted-foreground mt-1">当前无活跃运行迹象</p>
              </div>
              <div className="rounded-lg border bg-rose-500/5 p-4">
                <p className="text-xs text-muted-foreground">异常</p>
                <p className="text-2xl font-bold mt-1">{agentStatusSummary.error}</p>
                <p className="text-xs text-muted-foreground mt-1">最近会话中出现错误</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[11px] text-muted-foreground">
                统计口径与 `Agent 矩阵` 保持一致，优先依据最近会话状态与心跳配置推断。
              </p>
              <Link to="/agents">
                <Button variant="outline" size="sm">
                  打开 Agent 矩阵 <ArrowUpRight className="w-3 h-3 ml-1" />
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> 待处理事项
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg border bg-rose-500/5 p-4">
                <p className="text-xs text-muted-foreground">待审批</p>
                <p className="text-2xl font-bold mt-1">{pendingItems.approvals}</p>
                <p className="text-xs text-muted-foreground mt-1">任务看板本地草稿中的人工介入待确认</p>
              </div>
              <div className="rounded-lg border bg-amber-500/5 p-4">
                <p className="text-xs text-muted-foreground">已挂起</p>
                <p className="text-2xl font-bold mt-1">{pendingItems.blocked}</p>
                <p className="text-xs text-muted-foreground mt-1">等待人工续办或决策</p>
              </div>
              <div className="rounded-lg border bg-rose-500/5 p-4">
                <p className="text-xs text-muted-foreground">异常会话</p>
                <p className="text-2xl font-bold mt-1">{pendingItems.errorSessions.length}</p>
                <p className="text-xs text-muted-foreground mt-1">最近会话状态为 error/failed</p>
              </div>
              <div className="rounded-lg border bg-violet-500/5 p-4">
                <p className="text-xs text-muted-foreground">长时运行</p>
                <p className="text-2xl font-bold mt-1">{pendingItems.longRunningSessions.length}</p>
                <p className="text-xs text-muted-foreground mt-1">运行超过 30 分钟</p>
              </div>
            </div>

            <div className="space-y-2">
              {[
                pendingItems.approvals > 0 ? `有 ${pendingItems.approvals} 条人工介入待审批，建议优先在任务看板中收口。` : '',
                pendingItems.blocked > 0 ? `有 ${pendingItems.blocked} 条已挂起事项，可能需要继续派发或人工决策。` : '',
                pendingItems.errorSessions.length > 0 ? `最近检测到 ${pendingItems.errorSessions.length} 条异常会话，建议进入协作追踪排查上下文。` : '',
                pendingItems.longRunningSessions.length > 0 ? `有 ${pendingItems.longRunningSessions.length} 条会话长时间运行，建议检查是否阻塞。` : '',
              ]
                .filter(Boolean)
                .map((text) => (
                  <div key={text} className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
                    {text}
                  </div>
                ))}
              {pendingItems.approvals === 0 &&
              pendingItems.blocked === 0 &&
              pendingItems.errorSessions.length === 0 &&
              pendingItems.longRunningSessions.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-6 text-center text-sm text-muted-foreground">
                  当前没有需要立即处理的待办项
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[11px] text-muted-foreground">
                首页优先显示需要人立即介入的事项；其中人工介入记录当前仍来自任务看板本地草稿，详细处理入口在任务看板与协作追踪。
              </p>
              <div className="flex gap-2 flex-wrap">
                <Link to="/tasks">
                  <Button variant="outline" size="sm">
                    打开任务看板
                  </Button>
                </Link>
                <Link to="/collaboration?tab=timeline">
                  <Button variant="outline" size="sm">
                    打开协作追踪
                  </Button>
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Power className="w-4 h-4" /> 控制中心快捷操作
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {controlActionsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              正在加载当前实例支持的控制动作…
            </div>
          ) : controlActions.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-muted/30 py-6 text-center text-sm text-muted-foreground">
              当前未识别到可展示的控制动作
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {controlActions.map((action) => (
                <div key={action.key} className="rounded-lg border p-4 space-y-3 bg-card">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-medium">{action.label}</p>
                    <Badge variant={action.available ? 'success' : 'secondary'} className="text-[10px]">
                      {action.available ? '可执行' : '不可执行'}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{action.description}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {action.matchedMethod ? `当前方法：${action.matchedMethod}` : action.reason}
                  </p>
                  <HighRiskActionButton
                    size="sm"
                    variant={action.available ? 'default' : 'outline'}
                    className="w-full"
                    idleLabel="执行"
                    confirmLabel={action.key === 'doctor' ? '确认诊断' : '确认执行'}
                    busyLabel="执行中…"
                    riskLabel={action.key === 'doctor' ? '运行态诊断' : '影响运行态'}
                    riskMeta={action.key === 'doctor' ? '将刷新当前实例状态' : '可能改变当前实例行为'}
                    riskText={action.key === 'doctor'
                      ? '再次点击将立即触发系统诊断动作，并刷新当前实例状态。'
                      : `再次点击将执行「${action.label}」，可能影响当前实例运行状态。`}
                    icon={action.key === 'doctor' ? <Stethoscope className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                    loading={controlActionBusy === action.key}
                    disabled={!action.available || controlActionBusy != null || readOnly || !allowMutations}
                    onConfirm={() => handleControlAction(action.key)}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[11px] text-muted-foreground">
              动作能力取决于当前 Gateway 暴露的方法；未暴露的控制项会自动禁用。
            </p>
            <Link to="/settings">
              <Button variant="outline" size="sm">
                查看诊断详情 <ArrowUpRight className="w-3 h-3 ml-1" />
              </Button>
            </Link>
          </div>
          {controlActionFeedback ? (
            <div
              className={cn(
                'rounded-lg border px-3 py-2 text-sm',
                controlActionFeedback.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
              )}
            >
              {controlActionFeedback.text}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <CircleDollarSign className="w-4 h-4" /> 今日 Token 摘要
          </CardTitle>
        </CardHeader>
        <CardContent>
          {tokenSummary.loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              正在加载今日用量摘要…
            </div>
          ) : tokenSummary.error ? (
            <div className="text-sm text-rose-600">{tokenSummary.error}</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-lg border bg-muted/40 p-4">
                <p className="text-xs text-muted-foreground">今日总 Token</p>
                <p className="text-2xl font-bold mt-1">{(tokenSummary.totalTokens / 1000).toFixed(1)}K</p>
                <p className="text-xs text-muted-foreground mt-1">来自 {tokenSummary.sessionCount} 个会话</p>
              </div>
              <div className="rounded-lg border bg-muted/40 p-4">
                <p className="text-xs text-muted-foreground">今日估算成本</p>
                <p className="text-2xl font-bold mt-1">${tokenSummary.totalCost.toFixed(4)}</p>
                <p className="text-xs text-muted-foreground mt-1">按当前用量接口汇总</p>
              </div>
              <div className="rounded-lg border bg-muted/40 p-4">
                <p className="text-xs text-muted-foreground">最高消耗代理</p>
                <p className="text-lg font-bold mt-1 truncate" title={tokenSummary.topAgent}>{tokenSummary.topAgent}</p>
                <p className="text-xs text-muted-foreground mt-1">{(tokenSummary.topAgentTokens / 1000).toFixed(1)}K Token</p>
              </div>
              <div className="rounded-lg border bg-muted/40 p-4">
                <p className="text-xs text-muted-foreground">活跃模型数</p>
                <p className="text-2xl font-bold mt-1">{tokenSummary.modelCount}</p>
                <p className="text-xs text-muted-foreground mt-1">今日已调用模型</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> 人工介入摘要
            </CardTitle>
            <Badge variant="secondary" className="text-[10px]">来自任务看板本地草稿</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {interventionCounts.all === 0 ? (
            <div className="rounded-lg border border-dashed bg-muted/30 py-8 text-center text-sm text-muted-foreground">
              当前还没有人工介入记录（本地草稿）
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="rounded-lg border bg-muted/30 p-4">
                  <p className="text-xs text-muted-foreground">介入总数</p>
                  <p className="text-2xl font-bold mt-1">{interventionCounts.all}</p>
                </div>
                <div className="rounded-lg border bg-rose-500/5 p-4">
                  <p className="text-xs text-muted-foreground">待审批</p>
                  <p className="text-2xl font-bold mt-1">{interventionCounts.pending}</p>
                </div>
                <div className="rounded-lg border bg-amber-500/5 p-4">
                  <p className="text-xs text-muted-foreground">已挂起</p>
                  <p className="text-2xl font-bold mt-1">{interventionCounts.onHold}</p>
                </div>
                <div className="rounded-lg border bg-emerald-500/5 p-4">
                  <p className="text-xs text-muted-foreground">已批准</p>
                  <p className="text-2xl font-bold mt-1">{interventionCounts.approved}</p>
                </div>
                <div className="rounded-lg border bg-violet-500/5 p-4">
                  <p className="text-xs text-muted-foreground">已续办</p>
                  <p className="text-2xl font-bold mt-1">{interventionCounts.followup}</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-sm font-medium">最近介入动态</p>
                  <Link to="/tasks">
                    <Button variant="outline" size="sm">
                      打开任务看板 <ArrowUpRight className="w-3 h-3 ml-1" />
                    </Button>
                  </Link>
                </div>
                {recentInterventionActivities.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-background/70 py-6 text-center text-sm text-muted-foreground">
                    最近暂无新的介入动态
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recentInterventionActivities.map((item) => {
                      const targetSessionKey = item.followupSessionKey ?? item.sessionKey
                      const params = new URLSearchParams()
                      params.set('tab', 'timeline')
                      params.set('sessionKey', targetSessionKey)
                      params.set('highlightSession', targetSessionKey)
                      return (
                        <div key={item.id} className="rounded-lg border bg-card px-3 py-3">
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-medium truncate">{item.title}</p>
                                <Badge variant="secondary" className="text-[10px]">
                                  {item.kind === 'status' ? '状态更新' : item.kind === 'sync' ? '写回会话' : '续办任务'}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-1 break-all">{item.summary}</p>
                              <p className="text-[11px] text-muted-foreground mt-1">{new Date(item.changedAt).toLocaleString('zh-CN')}</p>
                            </div>
                            <Link to={`/collaboration?${params.toString()}`}>
                              <Button variant="outline" size="sm">
                                协作页查看
                              </Button>
                            </Link>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Channels overview */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">频道状态</CardTitle>
          </CardHeader>
          <CardContent>
            {channelOrder.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">暂无频道数据</p>
            ) : (
              <div className="space-y-3">
                {channelOrder.map((key: string) => {
                  const ch = channels[key]
                  if (!ch) return null
                  const label = channelLabels[key] || key
                  const bot = ch.probe?.bot
                  return (
                    <div key={key} className="flex items-center gap-3 p-3 rounded-lg border">
                      <div className={cn('w-2.5 h-2.5 rounded-full shrink-0',
                        ch.running ? 'bg-emerald-500 animate-pulse' :
                        ch.configured ? 'bg-amber-500' : 'bg-gray-400'
                      )} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm">{label}</span>
                          <Badge variant="secondary" className="text-[10px]">
                            {ch.running ? '运行中' : ch.configured ? '已配置' : '未配置'}
                          </Badge>
                        </div>
                        {bot && (
                          <p className="text-xs text-muted-foreground mt-0.5">
                            @{bot.username} (ID: {bot.id})
                          </p>
                        )}
                      </div>
                      {ch.probe?.ok && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                      {ch.lastError && <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />}
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* System resources */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <CardTitle className="text-base flex items-center gap-2">
                <Cpu className="w-4 h-4" /> 系统资源
              </CardTitle>
              {res ? (
                <Badge variant={res.source === 'panel-local' ? 'secondary' : 'success'}>
                  来源：{res.sourceLabel}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {res ? (
              <>
                <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  当前来源主机：{res.sourceHost}
                  {res.sameHostDeployment
                    ? '。当前控制面板与 OpenClaw 在同一台机器，因此这里显示的就是目标宿主机资源。'
                    : res.source === 'panel-local'
                    ? '。当前为分机部署场景，当前版本只保证识别目标 OpenClaw 主机；这里继续展示控制面板后端所在机器资源。'
                    : '。当前显示的是 OpenClaw 宿主机资源。'}
                </div>
                <div className="rounded-lg border border-dashed bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                  {res.targetLabel}
                  {res.targetPlatform ? ` · ${res.targetPlatform}` : ''}
                </div>
                <div className="rounded-lg border border-dashed bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground">
                  {res.remoteMetricsHint}
                </div>
                <div className="rounded-lg border border-dashed bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                  节点链路：{res.nodeTransportAvailable ? '已具备 node 调用能力' : '当前实例未开放 node 调用能力'}
                  {` · 在线 node 数：${res.connectedNodeCount}`}
                  {res.nodeCountSource === 'node.list' ? '（来自 node.list）' : '（来自 presence）'}
                </div>
                <ResourceGauge
                  label="CPU 使用率"
                  value={res.cpuUsage}
                  max={100}
                  unit="%"
                  color={res.cpuUsage > 80 ? 'bg-rose-500' : res.cpuUsage > 60 ? 'bg-amber-500' : 'bg-emerald-500'}
                />
                <ResourceGauge
                  label="内存使用"
                  value={res.memoryUsage}
                  max={res.memoryTotal}
                  unit="GB"
                  color={res.memoryUsage / res.memoryTotal > 0.8 ? 'bg-rose-500' : 'bg-primary'}
                />
                <ResourceGauge
                  label="磁盘使用"
                  value={res.diskUsage}
                  max={res.diskTotal}
                  unit="GB"
                  color="bg-violet-500"
                />
              </>
            ) : (
              <p className="text-sm text-muted-foreground py-4 text-center">加载中...</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Agents */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Agent 列表</CardTitle>
            <Link to="/agents">
              <Button variant="ghost" size="sm" className="text-xs">
                查看矩阵 <ArrowUpRight className="w-3 h-3 ml-1" />
              </Button>
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {agents.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              {loading ? '加载中...' : '暂无 Agent 数据'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {agents.map((agent: any) => (
                <div
                  key={dashboardAgentId(agent) || JSON.stringify(agent)}
                  className="flex items-center gap-3 p-3 rounded-lg border bg-background hover:bg-accent/50 transition-colors"
                >
                  <div className={cn(
                    'w-2.5 h-2.5 rounded-full shrink-0',
                    agent.isDefault ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
                  )} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{dashboardAgentId(agent) || 'unknown'}</span>
                      {agent.isDefault && <Badge variant="default" className="text-[10px] px-1.5 py-0">默认</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {agent.sessions?.count ?? 0} 个会话
                      {agent.heartbeat?.enabled && ` · 心跳 ${agent.heartbeat.every}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Gateway info */}
      {presence.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Gateway 节点</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {presence.map((p: any, i: number) => (
                <div key={`${p.host ?? 'host'}-${p.ip ?? 'ip'}-${p.mode ?? i}`} className="p-3 rounded-lg border text-sm">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-medium">{p.host}</span>
                    <Badge variant="secondary" className="text-[10px]">{p.mode}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {p.ip} · {p.platform} · {p.deviceFamily} · v{p.version}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
