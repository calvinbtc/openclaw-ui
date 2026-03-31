import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Coins,
  TrendingUp,
  AlertTriangle,
  Download,
  Calendar,
  Loader2,
  RefreshCw,
  Activity,
  Clock3,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import type {
  DailyCostRow,
  ModelUsageRow,
  SessionUsage,
  UsageCostPayload,
  UsageLogsPayload,
  UsagePayload,
  UsageSession,
  UsageTimeseriesPayload,
} from '@/lib/usage-types'
import { toast } from '@/lib/toast'
import { UsageSummaryCards } from '@/components/usage/UsageSummaryCards'
import { UsageRealtimeChart } from '@/components/usage/UsageRealtimeChart'
import { UsageModelChart } from '@/components/usage/UsageModelChart'
import { UsageAgentChart } from '@/components/usage/UsageAgentChart'
import { UsageSessionHeatList } from '@/components/usage/UsageSessionHeatList'
import { UsageLedgerStream } from '@/components/usage/UsageLedgerStream'
import { UsageLedgerTable } from '@/components/usage/UsageLedgerTable'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { UsageCostInsights, type CostInsightPick } from '@/components/usage/UsageCostInsights'
import {
  aggregateAgentSpend,
  aggregateModelLatencyBySessions,
  detectCostAnomalies,
} from '@/lib/usage-model-efficiency'

const COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899']
const BUDGET_STORAGE_KEY = 'openclaw-ui-usage-budgets'
type RangePreset = '7d' | '30d' | '90d' | 'all' | 'custom'

function formatKeyAsLabel(key: string): string {
  const parts = key.split(':').filter(Boolean)
  if (parts.length <= 1) return key
  return parts.slice(-2).join(' · ')
}

function sessionDisplayName(s: UsageSession): string {
  return s.label?.trim() || formatKeyAsLabel(s.key)
}

function sessionLastActivityDate(s: UsageSession): string {
  const fromBreakdown = s.usage?.dailyBreakdown?.map((d) => d.date) ?? []
  const fromModel = s.usage?.dailyModelUsage?.map((d) => d.date) ?? []
  const all = [...fromBreakdown, ...fromModel].filter(Boolean)
  if (all.length === 0) return ''
  const sorted = all.sort()
  return sorted[sorted.length - 1] ?? ''
}

function sessionModelLabel(session: UsageSession): string {
  const direct = [session.modelProvider, session.model].filter(Boolean).join(' / ')
  if (direct) return direct
  const firstModel = session.usage?.modelUsage?.[0]
  return firstModel ? `${firstModel.provider} / ${firstModel.model}` : 'unknown'
}

function parseModelFilterValue(value: string): { provider?: string; model?: string } {
  if (!value || value === 'all') return {}
  const [provider, ...rest] = value.split(' / ')
  const model = rest.join(' / ').trim()
  return {
    provider: provider?.trim() || undefined,
    model: model || undefined,
  }
}

function formatDateLabel(value: string): string {
  return value.length >= 10 ? value.slice(5) : value
}

function formatPointTimestamp(value: string | number | null): string {
  if (value == null) return '—'
  const parsed =
    typeof value === 'number'
      ? value
      : Number.isFinite(Number(value))
        ? Number(value)
        : Date.parse(value)
  if (Number.isFinite(parsed) && parsed > 0) {
    const date = new Date(parsed)
    const mm = String(date.getMonth() + 1).padStart(2, '0')
    const dd = String(date.getDate()).padStart(2, '0')
    const hh = String(date.getHours()).padStart(2, '0')
    const min = String(date.getMinutes()).padStart(2, '0')
    return `${mm}-${dd} ${hh}:${min}`
  }
  return String(value)
}

function timestampToDateKey(value: string | number | null): string {
  if (value == null) return ''
  const parsed =
    typeof value === 'number'
      ? value
      : Number.isFinite(Number(value))
        ? Number(value)
        : Date.parse(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return ''
  return new Date(parsed).toISOString().slice(0, 10)
}

function formatUsd(n: number): string {
  return `$${n.toFixed(2)}`
}

function formatUsdShort(n: number, digits = 3): string {
  return `$${n.toFixed(digits)}`
}

function loadBudgetConfig(): { daily: number; weekly: number; monthly: number } {
  if (typeof window === 'undefined') {
    return { daily: 5, weekly: 30, monthly: 120 }
  }
  try {
    const raw = window.localStorage.getItem(BUDGET_STORAGE_KEY)
    if (!raw) return { daily: 5, weekly: 30, monthly: 120 }
    const parsed = JSON.parse(raw) as { daily?: unknown; weekly?: unknown; monthly?: unknown }
    return {
      daily: typeof parsed.daily === 'number' && parsed.daily > 0 ? parsed.daily : 5,
      weekly: typeof parsed.weekly === 'number' && parsed.weekly > 0 ? parsed.weekly : 30,
      monthly: typeof parsed.monthly === 'number' && parsed.monthly > 0 ? parsed.monthly : 120,
    }
  } catch {
    return { daily: 5, weekly: 30, monthly: 120 }
  }
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function escapeCsvCell(value: unknown): string {
  const text = value == null ? '' : String(value)
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

function buildCsv(columns: string[], rows: Array<Record<string, unknown>>): string {
  const header = columns.map(escapeCsvCell).join(',')
  const body = rows.map((row) => columns.map((col) => escapeCsvCell(row[col])).join(',')).join('\n')
  return [header, body].filter(Boolean).join('\n')
}

function filterDailyByRange(
  rows: DailyCostRow[],
  preset: RangePreset,
  customStart: string,
  customEnd: string,
): DailyCostRow[] {
  if (preset === 'all') return rows
  if (preset === 'custom') {
    if (!customStart || !customEnd) return rows
    return rows.filter((row) => row.date >= customStart && row.date <= customEnd)
  }
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90
  return rows.slice(-days)
}

function isDateInRange(date: string, preset: RangePreset, customStart: string, customEnd: string, knownDates: string[]): boolean {
  if (!date) return preset === 'all'
  if (preset === 'all') return true
  if (preset === 'custom') {
    if (!customStart || !customEnd) return true
    return date >= customStart && date <= customEnd
  }
  const filteredDates = filterDailyByRange(
    knownDates.map((item) => ({
      date: item,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      totalCost: 0,
    })),
    preset,
    customStart,
    customEnd,
  ).map((item) => item.date)
  if (filteredDates.length === 0) return true
  return date >= filteredDates[0] && date <= filteredDates[filteredDates.length - 1]
}

export default function Usage() {
  const [costPayload, setCostPayload] = useState<UsageCostPayload | null>(null)
  const [usagePayload, setUsagePayload] = useState<UsagePayload | null>(null)
  const [logsPayload, setLogsPayload] = useState<UsageLogsPayload | null>(null)
  const [ledgerPayload, setLedgerPayload] = useState<UsageLogsPayload | null>(null)
  const [timeseriesPayload, setTimeseriesPayload] = useState<UsageTimeseriesPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [budgetDraft, setBudgetDraft] = useState(loadBudgetConfig)
  const [rangePreset, setRangePreset] = useState<RangePreset>('7d')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [sessionQuery, setSessionQuery] = useState('')
  const [agentFilter, setAgentFilter] = useState('all')
  const [modelFilter, setModelFilter] = useState('all')
  const [ledgerHighCostFirst, setLedgerHighCostFirst] = useState(false)
  const [ledgerOffset, setLedgerOffset] = useState(0)
  const [ledgerLimit, setLedgerLimit] = useState(20)
  const [ledgerSortBy, setLedgerSortBy] = useState<'timestamp' | 'totalTokens' | 'totalCost' | 'latencyMs'>('timestamp')
  const [ledgerSortOrder, setLedgerSortOrder] = useState<'asc' | 'desc'>('desc')
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true)
  const [refreshIntervalSec, setRefreshIntervalSec] = useState(15)
  const [lastRefreshAt, setLastRefreshAt] = useState<number | null>(null)

  const loadUsageData = useCallback(async (mode: 'initial' | 'manual' | 'poll' = 'manual') => {
    const isInitial = mode === 'initial'
    if (isInitial) {
      setLoading(true)
      setError(null)
    } else {
      setRefreshing(true)
    }
    try {
      const [costResult, usageResult, logsResult, timeseriesResult] = await Promise.allSettled([
        api.usageCost(),
        api.usage(),
        api.usageLogs({ limit: '200' }),
        api.usageTimeseries({ window: '1h' }),
      ])
      if (costResult.status !== 'fulfilled') throw costResult.reason
      if (usageResult.status !== 'fulfilled') throw usageResult.reason
      setCostPayload(costResult.value as UsageCostPayload)
      setUsagePayload(usageResult.value as UsagePayload)
      setLogsPayload(logsResult.status === 'fulfilled' ? (logsResult.value as UsageLogsPayload) : null)
      setTimeseriesPayload(timeseriesResult.status === 'fulfilled' ? (timeseriesResult.value as UsageTimeseriesPayload) : null)
      setLastRefreshAt(Date.now())
      setError(null)
    } catch (e) {
      const msg = e instanceof Error ? e.message : '加载失败'
      if (isInitial) {
        setCostPayload(null)
        setUsagePayload(null)
        setLogsPayload(null)
        setTimeseriesPayload(null)
        setError(msg)
      } else {
        setError(msg)
      }
    } finally {
      if (isInitial) {
        setLoading(false)
      } else {
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    void loadUsageData('initial')
  }, [loadUsageData])

  useEffect(() => {
    if (!autoRefreshEnabled) return
    const timer = window.setInterval(() => {
      void loadUsageData('poll')
    }, refreshIntervalSec * 1000)
    return () => window.clearInterval(timer)
  }, [autoRefreshEnabled, loadUsageData, refreshIntervalSec])

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(BUDGET_STORAGE_KEY, JSON.stringify(budgetDraft))
  }, [budgetDraft])

  useEffect(() => {
    setLedgerOffset(0)
  }, [agentFilter, modelFilter, rangePreset, customStart, customEnd, sessionQuery])

  const rawDaily = costPayload?.daily ?? []
  const knownDates = useMemo(() => rawDaily.map((item) => item.date).filter(Boolean), [rawDaily])
  const daily = useMemo(
    () => filterDailyByRange(rawDaily, rangePreset, customStart, customEnd),
    [customEnd, customStart, rangePreset, rawDaily],
  )
  const ledgerQueryParams = useMemo(() => {
    const params: Record<string, string> = {
      limit: String(ledgerLimit),
      offset: String(ledgerOffset),
      sortBy: ledgerSortBy,
      order: ledgerSortOrder,
    }
    if (agentFilter !== 'all') params.agentId = agentFilter
    const modelFilterParts = parseModelFilterValue(modelFilter)
    if (modelFilterParts.provider) params.provider = modelFilterParts.provider
    if (modelFilterParts.model) params.model = modelFilterParts.model
    if (sessionQuery.trim()) params.sessionKey = sessionQuery.trim()
    const rangeRows = filterDailyByRange(rawDaily, rangePreset, customStart, customEnd)
    const startDate = rangePreset === 'custom' ? customStart : rangeRows[0]?.date ?? ''
    const endDate = rangePreset === 'custom' ? customEnd : rangeRows[rangeRows.length - 1]?.date ?? ''
    if (startDate) params.startAt = `${startDate}T00:00:00.000Z`
    if (endDate) params.endAt = `${endDate}T23:59:59.999Z`
    return params
  }, [agentFilter, customEnd, customStart, ledgerLimit, ledgerOffset, ledgerSortBy, ledgerSortOrder, modelFilter, rangePreset, rawDaily, sessionQuery])
  const loadLedgerData = useCallback(async () => {
    setLedgerLoading(true)
    try {
      const payload = await api.usageLogs(ledgerQueryParams)
      setLedgerPayload(payload as UsageLogsPayload)
    } catch {
      setLedgerPayload(null)
    } finally {
      setLedgerLoading(false)
    }
  }, [ledgerQueryParams])

  useEffect(() => {
    void loadLedgerData()
  }, [lastRefreshAt, loadLedgerData])
  const todayDaily = daily.length > 0 ? daily[daily.length - 1] : null
  const weekSlice = useMemo(() => rawDaily.slice(-7), [rawDaily])

  const weekTotals = useMemo(() => {
    return weekSlice.reduce(
      (acc, d) => ({
        input: acc.input + (d.input ?? 0),
        output: acc.output + (d.output ?? 0),
        tokens: acc.tokens + (d.totalTokens ?? (d.input ?? 0) + (d.output ?? 0) + (d.cacheRead ?? 0)),
        cost: acc.cost + (d.totalCost ?? 0),
      }),
      { input: 0, output: 0, tokens: 0, cost: 0 },
    )
  }, [weekSlice])

  const rawSessions = usagePayload?.sessions ?? []
  const sessions = useMemo(() => {
    return rawSessions.filter((session) => {
      const activeDate = sessionLastActivityDate(session)
      if (!isDateInRange(activeDate, rangePreset, customStart, customEnd, knownDates)) return false
      if (agentFilter !== 'all' && (session.agentId || 'unknown') !== agentFilter) return false
      const modelFull = [session.modelProvider, session.model].filter(Boolean).join(' / ') || 'unknown'
      if (modelFilter !== 'all' && modelFull !== modelFilter) return false
      if (!sessionQuery.trim()) return true
      const q = sessionQuery.trim().toLowerCase()
      return [
        session.key,
        session.label,
        session.sessionId,
        session.agentId,
        session.channel,
        session.modelProvider,
        session.model,
      ].some((item) => String(item ?? '').toLowerCase().includes(q))
    })
  }, [agentFilter, customEnd, customStart, knownDates, modelFilter, rangePreset, rawSessions, sessionQuery])

  const operationalDailyRows = useMemo(() => {
    const map = new Map<string, DailyCostRow>()
    for (const session of sessions) {
      for (const row of session.usage?.dailyBreakdown ?? []) {
        if (!row.date) continue
        if (!isDateInRange(row.date, rangePreset, customStart, customEnd, knownDates)) continue
        const current = map.get(row.date) ?? {
          date: row.date,
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          totalCost: 0,
        }
        current.input += row.input ?? 0
        current.output += row.output ?? 0
        current.cacheRead += row.cacheRead ?? 0
        current.cacheWrite += row.cacheWrite ?? 0
        current.totalTokens +=
          row.tokens ?? (row.input ?? 0) + (row.output ?? 0) + (row.cacheRead ?? 0) + (row.cacheWrite ?? 0)
        current.totalCost += row.cost ?? 0
        map.set(row.date, current)
      }
    }
    const rows = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date))
    if (rows.length > 0) return rows
    if (agentFilter === 'all' && modelFilter === 'all' && !sessionQuery.trim()) return daily
    return []
  }, [agentFilter, customEnd, customStart, daily, knownDates, modelFilter, rangePreset, sessionQuery, sessions])

  const rangeTotals = useMemo(() => {
    return operationalDailyRows.reduce(
      (acc, d) => ({
        input: acc.input + (d.input ?? 0),
        output: acc.output + (d.output ?? 0),
        tokens: acc.tokens + (d.totalTokens ?? (d.input ?? 0) + (d.output ?? 0) + (d.cacheRead ?? 0)),
        cost: acc.cost + (d.totalCost ?? 0),
      }),
      { input: 0, output: 0, tokens: 0, cost: 0 },
    )
  }, [operationalDailyRows])

  const trendChartData = useMemo(() => {
    let cumulativeCost = 0
    return operationalDailyRows.map((d) => {
      cumulativeCost += d.totalCost ?? 0
      return {
        label: formatDateLabel(d.date),
        timestampLabel: d.date,
        inputTokens: d.input ?? 0,
        outputTokens: d.output ?? 0,
        totalTokens: d.totalTokens ?? (d.input ?? 0) + (d.output ?? 0) + (d.cacheRead ?? 0),
        cost: d.totalCost ?? 0,
        cumulativeCost,
      }
    })
  }, [operationalDailyRows])

  const agentUsageData = useMemo(() => {
    const map = new Map<string, { id: string; name: string; tokens: number; cost: number; fill: string }>()
    let colorIdx = 0
    for (const s of sessions) {
      const name = sessionDisplayName(s)
      const tokens = s.usage?.totalTokens ?? 0
      const cost = s.usage?.totalCost ?? 0
      const prev = map.get(s.key)
      if (prev) {
        prev.tokens += tokens
        prev.cost += cost
      } else {
        map.set(s.key, {
          id: s.key,
          name,
          tokens,
          cost,
          fill: COLORS[colorIdx % COLORS.length],
        })
        colorIdx += 1
      }
    }
    return Array.from(map.values())
  }, [sessions])

  const modelUsageData = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string
        name: string
        calls: number
        tokens: number
        cost: number
        avgCostPerCall: number
        costPer1kTokens: number
      }
    >()
    for (const s of sessions) {
      for (const m of s.usage?.modelUsage ?? []) {
        const id = `${m.provider}:${m.model}`
        const prev = map.get(id)
        const tokens = m.totals?.totalTokens ?? 0
        const cost = m.totals?.totalCost ?? 0
        const calls = m.count ?? 0
        if (prev) {
          prev.calls += calls
          prev.tokens += tokens
          prev.cost += cost
        } else {
          map.set(id, {
            id,
            name: `${m.provider} / ${m.model}`,
            calls,
            tokens,
            cost,
            avgCostPerCall: 0,
            costPer1kTokens: 0,
          })
        }
      }
    }
    return Array.from(map.values()).map((item) => ({
      ...item,
      avgCostPerCall: item.calls > 0 ? item.cost / item.calls : 0,
      costPer1kTokens: item.tokens > 0 ? (item.cost / item.tokens) * 1000 : 0,
    }))
  }, [sessions])

  const highUsageCard = useMemo(() => {
    if (agentUsageData.length === 0) {
      return { value: '—', subtitle: '暂无会话数据' }
    }
    const maxTokens = Math.max(...agentUsageData.map((a) => a.tokens), 1)
    const totalTok = agentUsageData.reduce((s, a) => s + a.tokens, 0)
    const alertCount = agentUsageData.filter((a) => a.tokens >= maxTokens * 0.8 && a.tokens > 0).length
    const top = [...agentUsageData].sort((a, b) => b.tokens - a.tokens)[0]
    const pct = totalTok > 0 ? (top.tokens / totalTok) * 100 : 0
    return {
      value: `${Math.max(alertCount, top.tokens > 0 ? 1 : 0)} 个`,
      subtitle: `${top.name} · 占总量 ${pct.toFixed(0)}%`,
    }
  }, [agentUsageData])

  const todayCost = todayDaily?.totalCost ?? 0
  const operationalTodayDaily =
    operationalDailyRows.length > 0 ? operationalDailyRows[operationalDailyRows.length - 1] : todayDaily
  const operationalTodayTokens = operationalTodayDaily
    ? operationalTodayDaily.totalTokens ??
      (operationalTodayDaily.input ?? 0) + (operationalTodayDaily.output ?? 0) + (operationalTodayDaily.cacheRead ?? 0)
    : 0
  const operationalTodayInput = operationalTodayDaily?.input ?? 0
  const operationalTodayOutput = operationalTodayDaily?.output ?? 0
  const operationalTodayCost = operationalTodayDaily?.totalCost ?? 0
  const rangeLabel = useMemo(() => {
    if (rangePreset === 'all') return '全部时间'
    if (rangePreset === 'custom') {
      if (customStart && customEnd) return `${customStart} ~ ${customEnd}`
      return '自定义范围'
    }
    return rangePreset === '7d' ? '近 7 日' : rangePreset === '30d' ? '近 30 日' : '近 90 日'
  }, [customEnd, customStart, rangePreset])
  const availableAgents = useMemo(
    () => Array.from(new Set(rawSessions.map((session) => session.agentId || 'unknown'))).sort(),
    [rawSessions],
  )
  const availableModels = useMemo(
    () => Array.from(new Set(rawSessions.map((session) => [session.modelProvider, session.model].filter(Boolean).join(' / ') || 'unknown'))).sort(),
    [rawSessions],
  )

  const canUseRealtimeWindow = agentFilter === 'all' && modelFilter === 'all' && !sessionQuery.trim()
  const realtimeChartData = useMemo(() => {
    if (canUseRealtimeWindow && timeseriesPayload?.points?.length) {
      return timeseriesPayload.points.map((point) => ({
        label: formatPointTimestamp(point.timestamp).slice(-5),
        timestampLabel: formatPointTimestamp(point.timestamp),
        inputTokens: point.input ?? 0,
        outputTokens: point.output ?? 0,
        totalTokens: point.totalTokens ?? (point.input ?? 0) + (point.output ?? 0) + (point.cacheRead ?? 0),
        cost: point.cost ?? 0,
        cumulativeCost: point.cumulativeCost ?? 0,
      }))
    }
    return trendChartData.slice(-12)
  }, [canUseRealtimeWindow, timeseriesPayload?.points, trendChartData])

  const realtimeChartSubtitle = canUseRealtimeWindow && realtimeChartData.length > 0 && timeseriesPayload?.points?.length
    ? '最近 1 小时全局采样，展示 Token 速率与累计成本'
    : '当前筛选条件下无短窗采样，已回退为聚合趋势视图'

  const modelCostChartRows = useMemo(
    () =>
      [...modelUsageData]
        .sort((a, b) => b.cost - a.cost)
        .slice(0, 8)
        .map((item, index) => ({
          name: item.name,
          cost: item.cost,
          tokens: item.tokens,
          calls: item.calls,
          color: COLORS[index % COLORS.length],
        })),
    [modelUsageData],
  )

  const hotSessions = useMemo(
    () =>
      [...sessions]
        .sort((a, b) => {
          const tokenGap = (b.usage?.totalTokens ?? 0) - (a.usage?.totalTokens ?? 0)
          if (tokenGap !== 0) return tokenGap
          return sessionLastActivityDate(b).localeCompare(sessionLastActivityDate(a))
        })
        .slice(0, 6)
        .map((session) => ({
          key: session.key,
          name: sessionDisplayName(session),
          model: sessionModelLabel(session),
          lastActivity: sessionLastActivityDate(session) || '最近活跃时间未知',
          tokens: session.usage?.totalTokens ?? 0,
          cost: session.usage?.totalCost ?? 0,
        })),
    [sessions],
  )

  const ledgerItems = useMemo(() => {
    const rows = (logsPayload?.logs ?? []).filter((item) => {
      const activeDate = timestampToDateKey(item.timestamp)
      if (!isDateInRange(activeDate, rangePreset, customStart, customEnd, knownDates)) return false
      if (agentFilter !== 'all' && item.agentId !== agentFilter) return false
      const modelLabel = [item.provider, item.model].filter(Boolean).join(' / ') || 'unknown'
      if (modelFilter !== 'all' && modelLabel !== modelFilter) return false
      if (!sessionQuery.trim()) return true
      const q = sessionQuery.trim().toLowerCase()
      return [
        item.sessionKey,
        item.label,
        item.agentId,
        item.provider,
        item.model,
        item.eventType,
        item.content,
      ].some((value) => String(value ?? '').toLowerCase().includes(q))
    })

    return [...rows].sort((a, b) => {
      if (ledgerHighCostFirst && a.totalCost !== b.totalCost) return b.totalCost - a.totalCost
      const ta =
        typeof a.timestamp === 'number'
          ? a.timestamp
          : Number.isFinite(Number(a.timestamp))
            ? Number(a.timestamp)
            : Date.parse(String(a.timestamp ?? ''))
      const tb =
        typeof b.timestamp === 'number'
          ? b.timestamp
          : Number.isFinite(Number(b.timestamp))
            ? Number(b.timestamp)
            : Date.parse(String(b.timestamp ?? ''))
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0)
    })
  }, [agentFilter, customEnd, customStart, knownDates, ledgerHighCostFirst, logsPayload?.logs, modelFilter, rangePreset, sessionQuery])

  const ledgerPartialCount = useMemo(
    () => ledgerItems.filter((item) => item.partial).length,
    [ledgerItems],
  )
  const ledgerTableItems = ledgerPayload?.logs ?? []
  const ledgerTablePartialCount = ledgerPayload?.partialCount ?? 0
  const ledgerTableTotalCount = ledgerPayload?.totalCount ?? ledgerTableItems.length
  const ledgerTableHasMore = ledgerPayload?.hasMore ?? false
  const ledgerTableOffset = ledgerPayload?.offset ?? ledgerOffset
  const ledgerTableLimit = ledgerPayload?.limit ?? ledgerLimit

  const monthProjection = useMemo(() => {
    if (rawDaily.length === 0) return 0
    const avgDaily = rawDaily.reduce((sum, item) => sum + (item.totalCost ?? 0), 0) / Math.max(rawDaily.length, 1)
    return avgDaily * 30
  }, [rawDaily])

  const budgetProgress = useMemo(() => {
    const dailyPct = budgetDraft.daily > 0 ? (todayCost / budgetDraft.daily) * 100 : 0
    const weeklyPct = budgetDraft.weekly > 0 ? (weekTotals.cost / budgetDraft.weekly) * 100 : 0
    const monthlyPct = budgetDraft.monthly > 0 ? (monthProjection / budgetDraft.monthly) * 100 : 0
    return { dailyPct, weeklyPct, monthlyPct }
  }, [budgetDraft.daily, budgetDraft.monthly, budgetDraft.weekly, monthProjection, todayCost, weekTotals.cost])

  const budgetAlerts = useMemo(() => {
    const alerts: Array<{ level: 'danger' | 'warning'; title: string; detail: string }> = []
    if (budgetProgress.dailyPct >= 100) {
      alerts.push({
        level: 'danger',
        title: '今日预算已超额',
        detail: `当前 ${formatUsd(todayCost)} / 预算 ${formatUsd(budgetDraft.daily)}`,
      })
    } else if (budgetProgress.dailyPct >= 80) {
      alerts.push({
        level: 'warning',
        title: '今日预算接近上限',
        detail: `已使用 ${budgetProgress.dailyPct.toFixed(0)}%`,
      })
    }
    if (budgetProgress.weeklyPct >= 100) {
      alerts.push({
        level: 'danger',
        title: '近 7 日预算已超额',
        detail: `当前 ${formatUsd(weekTotals.cost)} / 预算 ${formatUsd(budgetDraft.weekly)}`,
      })
    } else if (budgetProgress.weeklyPct >= 80) {
      alerts.push({
        level: 'warning',
        title: '近 7 日预算接近上限',
        detail: `已使用 ${budgetProgress.weeklyPct.toFixed(0)}%`,
      })
    }
    if (budgetProgress.monthlyPct >= 100) {
      alerts.push({
        level: 'danger',
        title: '月度投影预算已超额',
        detail: `预测 ${formatUsd(monthProjection)} / 预算 ${formatUsd(budgetDraft.monthly)}`,
      })
    } else if (budgetProgress.monthlyPct >= 80) {
      alerts.push({
        level: 'warning',
        title: '月度投影接近上限',
        detail: `预测已使用 ${budgetProgress.monthlyPct.toFixed(0)}%`,
      })
    }
    return alerts
  }, [budgetDraft.daily, budgetDraft.monthly, budgetDraft.weekly, budgetProgress.dailyPct, budgetProgress.monthlyPct, budgetProgress.weeklyPct, monthProjection, todayCost, weekTotals.cost])

  const anomalyAlerts = useMemo(() => {
    const sourceRows = operationalDailyRows.length > 0 ? operationalDailyRows : daily
    if (sourceRows.length < 4) return [] as Array<{ level: 'danger' | 'warning'; title: string; detail: string }>
    const previous = sourceRows.slice(0, -1)
    const latest = sourceRows[sourceRows.length - 1]
    const prevCostAvg = previous.reduce((sum, item) => sum + (item.totalCost ?? 0), 0) / Math.max(previous.length, 1)
    const prevTokenAvg = previous.reduce(
      (sum, item) => sum + (item.totalTokens ?? (item.input ?? 0) + (item.output ?? 0) + (item.cacheRead ?? 0)),
      0,
    ) / Math.max(previous.length, 1)
    const latestCost = latest.totalCost ?? 0
    const latestTokens = latest.totalTokens ?? (latest.input ?? 0) + (latest.output ?? 0) + (latest.cacheRead ?? 0)
    const alerts: Array<{ level: 'danger' | 'warning'; title: string; detail: string }> = []
    if (prevCostAvg > 0 && latestCost >= prevCostAvg * 2) {
      alerts.push({
        level: 'danger',
        title: '费用出现异常波动',
        detail: `${latest.date} 费用 ${formatUsdShort(latestCost, 4)}，约为前序均值 ${formatUsdShort(prevCostAvg, 4)} 的 ${(latestCost / prevCostAvg).toFixed(1)} 倍`,
      })
    } else if (prevCostAvg > 0 && latestCost >= prevCostAvg * 1.5) {
      alerts.push({
        level: 'warning',
        title: '费用明显抬升',
        detail: `${latest.date} 费用高于前序均值 ${(latestCost / prevCostAvg).toFixed(1)} 倍`,
      })
    }
    if (prevTokenAvg > 0 && latestTokens >= prevTokenAvg * 2) {
      alerts.push({
        level: 'danger',
        title: 'Token 用量出现异常波动',
        detail: `${latest.date} Token ${(latestTokens / 1000).toFixed(1)}K，约为前序均值 ${(prevTokenAvg / 1000).toFixed(1)}K 的 ${(latestTokens / prevTokenAvg).toFixed(1)} 倍`,
      })
    } else if (prevTokenAvg > 0 && latestTokens >= prevTokenAvg * 1.5) {
      alerts.push({
        level: 'warning',
        title: 'Token 用量明显抬升',
        detail: `${latest.date} Token 高于前序均值 ${(latestTokens / prevTokenAvg).toFixed(1)} 倍`,
      })
    }
    return alerts
  }, [daily, operationalDailyRows])

  const topCostSessions = useMemo(
    () =>
      [...sessions]
        .sort((a, b) => (b.usage?.totalCost ?? 0) - (a.usage?.totalCost ?? 0))
        .slice(0, 5)
        .map((session) => ({
          key: session.key,
          name: sessionDisplayName(session),
          cost: session.usage?.totalCost ?? 0,
          tokens: session.usage?.totalTokens ?? 0,
        })),
    [sessions],
  )

  const costInsights = useMemo(() => {
    const highestModel = [...modelUsageData].sort((a, b) => b.cost - a.cost)[0] ?? null
    const mostExpensivePer1k = [...modelUsageData].sort((a, b) => b.costPer1kTokens - a.costPer1kTokens)[0] ?? null
    const highestSession = topCostSessions[0] ?? null
    return { highestModel, mostExpensivePer1k, highestSession }
  }, [modelUsageData, topCostSessions])

  const costEfficiencyProps = useMemo(() => {
    const latencyByModel = aggregateModelLatencyBySessions(sessions)
    const topAvgCall = [...modelUsageData]
      .filter((m) => m.calls >= 2 && m.cost > 0)
      .sort((a, b) => b.avgCostPerCall - a.avgCostPerCall)[0]
    const topAvgCallLoose = topAvgCall
      ?? [...modelUsageData].filter((m) => m.calls >= 1 && m.cost > 0).sort((a, b) => b.avgCostPerCall - a.avgCostPerCall)[0]

    const topAvgCostPerCall: CostInsightPick = topAvgCallLoose
      ? {
          label: topAvgCallLoose.name,
          sub: `${formatUsdShort(topAvgCallLoose.avgCostPerCall, 4)} / 次 · ${topAvgCallLoose.calls} 次调用`,
          value: formatUsdShort(topAvgCallLoose.avgCostPerCall, 4),
          empty: false,
        }
      : { label: '', value: '', empty: true }

    const per1k = costInsights.mostExpensivePer1k
    const topCostPer1k: CostInsightPick = per1k
      ? {
          label: per1k.name,
          sub: `${(per1k.tokens / 1000).toFixed(1)}K tokens · ${formatUsdShort(per1k.cost, 4)} 总成本`,
          value: formatUsdShort(per1k.costPer1kTokens, 4),
          empty: false,
        }
      : { label: '', value: '', empty: true }

    const withLat = modelUsageData
      .map((m) => {
        const lat = latencyByModel.get(m.id)
        return lat ? { ...m, avgLatencyMs: lat.avgLatencyMs } : null
      })
      .filter((x): x is typeof modelUsageData[number] & { avgLatencyMs: number } => x != null)
    const topL = [...withLat].sort((a, b) => b.avgLatencyMs - a.avgLatencyMs)[0]
    const topLatency: CostInsightPick = topL
      ? {
          label: topL.name,
          sub: `${topL.avgLatencyMs.toFixed(0)} ms（Token 加权归因）`,
          value: `${(topL.avgLatencyMs / 1000).toFixed(2)} s`,
          empty: false,
        }
      : { label: '', value: '', empty: true }

    const agents = aggregateAgentSpend(sessions)
    const topA = agents[0]
    const topAgentSpend: CostInsightPick = topA && topA.cost > 0
      ? {
          label: topA.agentId === 'unknown' ? '未标注 agentId' : topA.agentId,
          sub: `${formatUsdShort(topA.cost, 4)} · ${(topA.tokens / 1000).toFixed(1)}K tokens · ${topA.sessions} 个会话`,
          value: formatUsdShort(topA.cost, 4),
          empty: false,
        }
      : { label: '', value: '', empty: true }

    const anomalies = detectCostAnomalies(
      modelUsageData.map((m) => ({
        name: m.name,
        costPer1kTokens: m.costPer1kTokens,
        tokens: m.tokens,
        cost: m.cost,
      })),
    )

    return {
      topAvgCostPerCall,
      topCostPer1k,
      topLatency,
      topAgentSpend,
      anomalies,
    }
  }, [costInsights.mostExpensivePer1k, modelUsageData, sessions])

  const latestSession = sessions[0] ?? null
  const latestRemoteUpdateAt = useMemo(() => {
    const candidates = [
      costPayload?.updatedAt ?? 0,
      usagePayload?.updatedAt ?? 0,
      ...rawSessions.map((session) => (typeof session.updatedAt === 'number' ? session.updatedAt : 0)),
    ]
    const maxTs = Math.max(...candidates, 0)
    return maxTs > 0 ? maxTs : null
  }, [costPayload?.updatedAt, rawSessions, usagePayload?.updatedAt])
  const lastRefreshText = lastRefreshAt ? new Date(lastRefreshAt).toLocaleTimeString('zh-CN') : '—'
  const latestRemoteUpdateText = latestRemoteUpdateAt ? new Date(latestRemoteUpdateAt).toLocaleString('zh-CN') : '—'

  const realtimeSummaryItems = [
    {
      key: 'realtime-input',
      label: '今日输入 Token',
      value: `${(operationalTodayInput / 1000).toFixed(1)}K`,
      subtitle: '来自当前筛选条件下的当日累计',
      accentClassName: 'bg-sky-500/10 text-sky-600',
      icon: Activity,
    },
    {
      key: 'realtime-output',
      label: '今日输出 Token',
      value: `${(operationalTodayOutput / 1000).toFixed(1)}K`,
      subtitle: '输出侧即时消耗',
      accentClassName: 'bg-emerald-500/10 text-emerald-600',
      icon: TrendingUp,
    },
    {
      key: 'realtime-total',
      label: '今日总 Token',
      value: `${(operationalTodayTokens / 1000).toFixed(1)}K`,
      subtitle: `缓存读取 ${((operationalTodayDaily?.cacheRead ?? 0) / 1000).toFixed(1)}K`,
      accentClassName: 'bg-primary/10 text-primary',
      icon: Coins,
    },
    {
      key: 'realtime-cost',
      label: '今日成本',
      value: formatUsdShort(operationalTodayCost, 4),
      subtitle: '按当前筛选结果实时累计',
      accentClassName: 'bg-amber-500/10 text-amber-600',
      icon: Clock3,
    },
    {
      key: 'realtime-sessions',
      label: '当前活跃会话',
      value: `${sessions.length}`,
      subtitle: latestSession ? `最近会话：${sessionDisplayName(latestSession)}` : '暂无会话',
      accentClassName: 'bg-violet-500/10 text-violet-600',
      icon: Calendar,
    },
  ]

  const summaryItems = [
    {
      key: 'summary-range-tokens',
      label: `${rangeLabel} Token`,
      value: `${(rangeTotals.tokens / 1000).toFixed(0)}K`,
      subtitle: `输入 ${(rangeTotals.input / 1000).toFixed(0)}K / 输出 ${(rangeTotals.output / 1000).toFixed(0)}K`,
      accentClassName: 'bg-primary/10 text-primary',
      icon: TrendingUp,
    },
    {
      key: 'summary-range-cost',
      label: `${rangeLabel} 费用`,
      value: formatUsd(rangeTotals.cost),
      subtitle: 'USD · 已跟随当前筛选范围聚合',
      accentClassName: 'bg-amber-500/10 text-amber-600',
      icon: Coins,
    },
    {
      key: 'summary-sessions',
      label: '活跃会话',
      value: `${sessions.length}`,
      subtitle: sessions.length > 0 ? `最近活动：${sessionLastActivityDate(sessions[0]) || '—'}` : '当前范围暂无会话',
      accentClassName: 'bg-violet-500/10 text-violet-500',
      icon: Calendar,
    },
    {
      key: 'summary-high-usage',
      label: '高消耗预警',
      value: highUsageCard.value,
      subtitle: highUsageCard.subtitle,
      accentClassName: 'bg-rose-500/10 text-rose-500',
      icon: AlertTriangle,
    },
  ]

  const modelCostSum = modelUsageData.reduce((s, m) => s + m.cost, 0) || 1

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      range: {
        preset: rangePreset,
        label: rangeLabel,
        customStart,
        customEnd,
      },
      summary: {
        rangeTokens: rangeTotals.tokens,
        rangeCost: rangeTotals.cost,
        sessions: sessions.length,
      },
      daily,
      sessions,
      models: modelUsageData,
      agents: agentUsageData,
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    downloadTextFile(`openclaw-usage-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8')
    toast('用量报表已导出', 'success')
  }

  const handleExportCsv = () => {
    const rows: Array<Record<string, unknown>> = [
      { section: 'summary', metric: 'rangeLabel', value: rangeLabel },
      { section: 'summary', metric: 'rangeTokens', value: rangeTotals.tokens },
      { section: 'summary', metric: 'rangeCostUsd', value: rangeTotals.cost },
      { section: 'summary', metric: 'sessionCount', value: sessions.length },
      ...daily.map((item) => ({
        section: 'daily',
        date: item.date,
        inputTokens: item.input ?? 0,
        outputTokens: item.output ?? 0,
        totalTokens: item.totalTokens ?? (item.input ?? 0) + (item.output ?? 0) + (item.cacheRead ?? 0),
        totalCostUsd: item.totalCost ?? 0,
      })),
      ...agentUsageData.map((item) => ({
        section: 'agent',
        agentId: item.id,
        agentName: item.name,
        totalTokens: item.tokens,
        totalCostUsd: item.cost,
      })),
      ...modelUsageData.map((item) => ({
        section: 'model',
        modelName: item.name,
        calls: item.calls,
        totalTokens: item.tokens,
        totalCostUsd: item.cost,
        avgCostPerCallUsd: item.avgCostPerCall,
        costPer1kTokensUsd: item.costPer1kTokens,
      })),
      ...sessions.map((item) => ({
        section: 'session',
        sessionKey: item.key,
        sessionName: sessionDisplayName(item),
        agentId: item.agentId ?? '',
        channel: item.channel ?? '',
        modelProvider: item.modelProvider ?? '',
        model: item.model ?? '',
        totalTokens: item.usage?.totalTokens ?? 0,
        totalCostUsd: item.usage?.totalCost ?? 0,
        lastActivityDate: sessionLastActivityDate(item),
      })),
    ]
    const csv = buildCsv(
      [
        'section',
        'metric',
        'value',
        'date',
        'inputTokens',
        'outputTokens',
        'totalTokens',
        'totalCostUsd',
        'agentId',
        'agentName',
        'modelName',
        'calls',
        'avgCostPerCallUsd',
        'costPer1kTokensUsd',
        'sessionKey',
        'sessionName',
        'channel',
        'modelProvider',
        'model',
        'lastActivityDate',
      ],
      rows,
    )
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    downloadTextFile(`openclaw-usage-${stamp}.csv`, csv, 'text/csv;charset=utf-8')
    toast('CSV 报表已导出', 'success')
  }

  const handleExportLedgerCsv = () => {
    const rows = ledgerItems.map((item) => ({
      timestamp: item.timestamp ?? '',
      sessionKey: item.sessionKey,
      sessionLabel: item.label ?? '',
      agentId: item.agentId,
      provider: item.provider,
      model: item.model,
      eventType: item.eventType,
      inputTokens: item.inputTokens,
      outputTokens: item.outputTokens,
      totalTokens: item.totalTokens,
      totalCostUsd: item.totalCost,
      latencyMs: item.latencyMs ?? '',
      partial: item.partial ? 'true' : 'false',
      source: item.source,
      content: item.content ?? '',
    }))
    const csv = buildCsv(
      [
        'timestamp',
        'sessionKey',
        'sessionLabel',
        'agentId',
        'provider',
        'model',
        'eventType',
        'inputTokens',
        'outputTokens',
        'totalTokens',
        'totalCostUsd',
        'latencyMs',
        'partial',
        'source',
        'content',
      ],
      rows,
    )
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    downloadTextFile(`openclaw-usage-ledger-${stamp}.csv`, csv, 'text/csv;charset=utf-8')
    toast('当前流水视图已导出', 'success')
  }

  const handleExportLedgerTableCsv = () => {
    const rows = ledgerTableItems.map((item) => ({
      timestamp: item.timestamp ?? '',
      sessionKey: item.sessionKey,
      sessionLabel: item.label ?? '',
      agentId: item.agentId,
      provider: item.provider,
      model: item.model,
      eventType: item.eventType,
      inputTokens: item.inputTokens,
      outputTokens: item.outputTokens,
      totalTokens: item.totalTokens,
      totalCostUsd: item.totalCost,
      latencyMs: item.latencyMs ?? '',
      partial: item.partial ? 'true' : 'false',
      source: item.source,
      content: item.content ?? '',
    }))
    const csv = buildCsv(
      [
        'timestamp',
        'sessionKey',
        'sessionLabel',
        'agentId',
        'provider',
        'model',
        'eventType',
        'inputTokens',
        'outputTokens',
        'totalTokens',
        'totalCostUsd',
        'latencyMs',
        'partial',
        'source',
        'content',
      ],
      rows,
    )
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    downloadTextFile(`openclaw-usage-ledger-table-${stamp}.csv`, csv, 'text/csv;charset=utf-8')
    toast('当前台账页已导出', 'success')
  }

  const handleLedgerSortChange = (key: 'timestamp' | 'totalTokens' | 'totalCost' | 'latencyMs') => {
    setLedgerOffset(0)
    if (ledgerSortBy === key) {
      setLedgerSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
      return
    }
    setLedgerSortBy(key)
    setLedgerSortOrder('desc')
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[320px] gap-3 text-muted-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm">正在加载用量数据…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold">用量统计</h1>
          <p className="text-sm text-muted-foreground mt-1">Token 消耗追踪与成本分析</p>
        </div>
        <Card>
          <CardContent className="p-8 text-center text-sm text-destructive">
            <AlertTriangle className="w-8 h-8 mx-auto mb-2 opacity-80" />
            <p>无法加载用量数据：{error}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">用量统计</h1>
          <p className="text-sm text-muted-foreground mt-1">Token 消耗追踪与成本分析</p>
          <p className="text-xs text-muted-foreground mt-1">当前分析范围：{rangeLabel}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => void loadUsageData('manual')} disabled={refreshing}>
            <RefreshCw className={cn('w-4 h-4 mr-2', refreshing && 'animate-spin')} /> 立即刷新
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="w-4 h-4 mr-2" /> 导出 CSV
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportJson}>
            <Download className="w-4 h-4 mr-2" /> 导出 JSON
          </Button>
        </div>
      </div>

      <PanelAuditStrip
        scope="usage"
        label="来自面板后端：拉取成本数据时的阈值与波动检测；关闭后仍可在协作页事件流中查看后续推送。"
      />

      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="rounded-xl border bg-muted/20 px-4 py-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={autoRefreshEnabled ? 'success' : 'secondary'} className="text-[10px]">
                    {autoRefreshEnabled ? '实时更新中' : '自动刷新已暂停'}
                  </Badge>
                  {refreshing ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      正在刷新
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  最近刷新：{lastRefreshText} | 最近远端更新时间：{latestRemoteUpdateText}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  variant={autoRefreshEnabled ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setAutoRefreshEnabled((prev) => !prev)}
                >
                  {autoRefreshEnabled ? '暂停自动刷新' : '开启自动刷新'}
                </Button>
                <select
                  className="h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                  value={String(refreshIntervalSec)}
                  onChange={(e) => setRefreshIntervalSec(Number(e.target.value))}
                  disabled={!autoRefreshEnabled}
                >
                  <option value="5">5 秒</option>
                  <option value="15">15 秒</option>
                  <option value="30">30 秒</option>
                </select>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { key: '7d', label: '近 7 日' },
              { key: '30d', label: '近 30 日' },
              { key: '90d', label: '近 90 日' },
              { key: 'all', label: '全部时间' },
              { key: 'custom', label: '自定义' },
            ].map((item) => (
              <Button
                key={item.key}
                variant={rangePreset === item.key ? 'default' : 'outline'}
                size="sm"
                onClick={() => {
                  setRangePreset(item.key as RangePreset)
                  if (item.key === 'custom' && rawDaily.length > 0 && (!customStart || !customEnd)) {
                    const fallbackStart = rawDaily[Math.max(rawDaily.length - 7, 0)]?.date ?? rawDaily[0]?.date ?? ''
                    const fallbackEnd = rawDaily[rawDaily.length - 1]?.date ?? ''
                    setCustomStart(fallbackStart)
                    setCustomEnd(fallbackEnd)
                  }
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
          {rangePreset === 'custom' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">开始日期</label>
                <input
                  type="date"
                  className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">结束日期</label>
                <input
                  type="date"
                  className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                />
              </div>
            </div>
          ) : null}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">搜索会话 / Agent / 模型</label>
              <input
                className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                value={sessionQuery}
                onChange={(e) => setSessionQuery(e.target.value)}
                placeholder="输入会话 key、名称、Agent、模型"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">Agent 筛选</label>
              <select
                className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
              >
                <option value="all">全部 Agent</option>
                {availableAgents.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">模型筛选</label>
              <select
                className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
              >
                <option value="all">全部模型</option>
                {availableModels.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      <UsageSummaryCards items={realtimeSummaryItems} columnsClassName="grid-cols-1 sm:grid-cols-2 xl:grid-cols-5" />

      {/* Summary */}
      <UsageSummaryCards items={summaryItems} columnsClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" />

      <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">预算告警</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3">
              {[
                { key: 'daily', label: '日预算', value: budgetDraft.daily, progress: budgetProgress.dailyPct, used: todayCost },
                { key: 'weekly', label: '周预算', value: budgetDraft.weekly, progress: budgetProgress.weeklyPct, used: weekTotals.cost },
                { key: 'monthly', label: '月预算投影', value: budgetDraft.monthly, progress: budgetProgress.monthlyPct, used: monthProjection },
              ].map((item) => (
                <div key={item.key} className="rounded-lg border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium">{item.label}</p>
                    <Badge
                      variant={item.progress >= 100 ? 'destructive' : item.progress >= 80 ? 'warning' : 'secondary'}
                      className="text-[10px]"
                    >
                      {Math.min(item.progress, 999).toFixed(0)}%
                    </Badge>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                    value={item.value}
                    onChange={(e) =>
                      setBudgetDraft((prev) => ({
                        ...prev,
                        [item.key]: Number(e.target.value || 0),
                      }))
                    }
                  />
                  <Progress
                    value={Math.min(item.progress, 100)}
                    className="h-2"
                    indicatorClassName={
                      item.progress >= 100 ? 'bg-rose-500' : item.progress >= 80 ? 'bg-amber-500' : 'bg-emerald-500'
                    }
                  />
                  <p className="text-[11px] text-muted-foreground">
                    已使用 {formatUsdShort(item.used, 4)} / 预算 {formatUsdShort(item.value, 2)}
                  </p>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {budgetAlerts.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-muted/30 py-6 text-center text-sm text-muted-foreground">
                  当前未触发预算告警
                </div>
              ) : (
                budgetAlerts.map((alert) => (
                  <div
                    key={`${alert.level}-${alert.title}`}
                    className={cn(
                      'rounded-lg border px-3 py-3',
                      alert.level === 'danger'
                        ? 'border-rose-500/30 bg-rose-500/10'
                        : 'border-amber-500/30 bg-amber-500/10',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4" />
                      <p className="text-sm font-medium">{alert.title}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1">{alert.detail}</p>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">成本分析摘要</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                {
                  title: '最高总成本模型',
                  value: costInsights.highestModel?.name ?? '—',
                  detail: costInsights.highestModel ? formatUsdShort(costInsights.highestModel.cost, 4) : '暂无模型数据',
                },
                {
                  title: '单千 Token 最贵模型',
                  value: costInsights.mostExpensivePer1k?.name ?? '—',
                  detail: costInsights.mostExpensivePer1k
                    ? `${formatUsdShort(costInsights.mostExpensivePer1k.costPer1kTokens, 4)} / 1K Token`
                    : '暂无模型数据',
                },
                {
                  title: '最高成本会话',
                  value: costInsights.highestSession?.name ?? '—',
                  detail: costInsights.highestSession
                    ? `${formatUsdShort(costInsights.highestSession.cost, 4)} · ${(costInsights.highestSession.tokens / 1000).toFixed(1)}K Token`
                    : '暂无会话数据',
                },
              ].map((item) => (
                <div key={item.title} className="rounded-lg border p-3">
                  <p className="text-[11px] text-muted-foreground">{item.title}</p>
                  <p className="text-sm font-medium mt-1 break-words">{item.value}</p>
                  <p className="text-[11px] text-muted-foreground mt-2">{item.detail}</p>
                </div>
              ))}
            </div>
            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3 mb-3">
                <p className="text-sm font-medium">Top 成本会话</p>
                <Badge variant="secondary" className="text-[10px]">
                  按总费用排序
                </Badge>
              </div>
              <div className="space-y-2">
                {topCostSessions.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">暂无会话成本数据</p>
                ) : (
                  topCostSessions.map((item, index) => (
                    <div key={item.key} className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2">
                      <Badge variant="outline" className="text-[10px] shrink-0">
                        TOP {index + 1}
                      </Badge>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{item.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{item.key}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-medium">{formatUsdShort(item.cost, 4)}</p>
                        <p className="text-[11px] text-muted-foreground">{(item.tokens / 1000).toFixed(1)}K Token</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <UsageCostInsights
        rangeLabel={rangeLabel}
        topAvgCostPerCall={costEfficiencyProps.topAvgCostPerCall}
        topCostPer1k={costEfficiencyProps.topCostPer1k}
        topLatency={costEfficiencyProps.topLatency}
        topAgentSpend={costEfficiencyProps.topAgentSpend}
        anomalies={costEfficiencyProps.anomalies}
      />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">异常波动提示</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {anomalyAlerts.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-muted/30 py-6 text-center text-sm text-muted-foreground">
              当前范围内未识别到明显异常波动
            </div>
          ) : (
            anomalyAlerts.map((alert) => (
              <div
                key={`${alert.level}-${alert.title}`}
                className={cn(
                  'rounded-lg border px-3 py-3',
                  alert.level === 'danger'
                    ? 'border-rose-500/30 bg-rose-500/10'
                    : 'border-amber-500/30 bg-amber-500/10',
                )}
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <p className="text-sm font-medium">{alert.title}</p>
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">{alert.detail}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="ops" className="space-y-4">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="ops">运营视角</TabsTrigger>
          <TabsTrigger value="trend">趋势图</TabsTrigger>
          <TabsTrigger value="agent">按代理</TabsTrigger>
          <TabsTrigger value="model">按模型</TabsTrigger>
          <TabsTrigger value="ledger">台账</TabsTrigger>
          <TabsTrigger value="stream">实时流水</TabsTrigger>
        </TabsList>

        <TabsContent value="ops">
          <div className="space-y-6">
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-6">
              <UsageRealtimeChart
                title="最近时段 Token 速率图"
                subtitle={realtimeChartSubtitle}
                data={realtimeChartData}
                emptyText="暂无近时段采样数据"
              />
              <UsageSessionHeatList items={hotSessions} />
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <UsageModelChart rows={modelCostChartRows} />
              <UsageAgentChart rows={agentUsageData} />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="trend">
          <UsageRealtimeChart
            title={`${rangeLabel} Token 用量与成本趋势`}
            subtitle="已跟随当前筛选条件聚合；右轴展示累计成本"
            data={trendChartData}
            emptyText="暂无日度成本数据"
          />
        </TabsContent>

        <TabsContent value="agent">
          <UsageAgentChart rows={agentUsageData} />
        </TabsContent>

        <TabsContent value="model">
          <div className="space-y-6">
            <UsageModelChart rows={modelCostChartRows} />
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">各模型调用统计</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  {modelUsageData.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无模型用量</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="px-4 py-3 text-left font-medium text-muted-foreground">模型</th>
                          <th className="px-4 py-3 text-right font-medium text-muted-foreground">调用次数</th>
                          <th className="px-4 py-3 text-right font-medium text-muted-foreground">Token 总量</th>
                          <th className="px-4 py-3 text-right font-medium text-muted-foreground">费用</th>
                          <th className="px-4 py-3 text-right font-medium text-muted-foreground">单次成本</th>
                          <th className="px-4 py-3 text-right font-medium text-muted-foreground">每 1K Token</th>
                          <th className="px-4 py-3 text-right font-medium text-muted-foreground">占比</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...modelUsageData]
                          .sort((a, b) => b.cost - a.cost)
                          .map((m, i) => (
                            <tr key={m.name} className="border-b last:border-0 hover:bg-muted/50">
                              <td className="flex items-center gap-2 px-4 py-3 font-medium">
                                <div className="h-2 w-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                                {m.name}
                              </td>
                              <td className="px-4 py-3 text-right">{m.calls}</td>
                              <td className="px-4 py-3 text-right">{(m.tokens / 1000).toFixed(1)}K</td>
                              <td className="px-4 py-3 text-right font-medium">{formatUsd(m.cost)}</td>
                              <td className="px-4 py-3 text-right">{formatUsdShort(m.avgCostPerCall, 4)}</td>
                              <td className="px-4 py-3 text-right">{formatUsdShort(m.costPer1kTokens, 4)}</td>
                              <td className="px-4 py-3 text-right">
                                <Badge variant="secondary" className="text-[10px]">
                                  {((m.cost / modelCostSum) * 100).toFixed(0)}%
                                </Badge>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="ledger">
          <UsageLedgerTable
            items={ledgerTableItems}
            totalCount={ledgerTableTotalCount}
            partialCount={ledgerTablePartialCount}
            offset={ledgerTableOffset}
            limit={ledgerTableLimit}
            hasMore={ledgerTableHasMore}
            loading={ledgerLoading}
            sortBy={ledgerSortBy}
            sortOrder={ledgerSortOrder}
            onSortChange={handleLedgerSortChange}
            onPageChange={setLedgerOffset}
            onPageSizeChange={(value) => {
              setLedgerLimit(value)
              setLedgerOffset(0)
            }}
            onExportCsv={handleExportLedgerTableCsv}
          />
        </TabsContent>

        <TabsContent value="stream">
          <UsageLedgerStream
            items={ledgerItems}
            partialCount={ledgerPartialCount}
            totalEvents={ledgerItems.length}
            highCostFirst={ledgerHighCostFirst}
            onToggleHighCostFirst={() => setLedgerHighCostFirst((prev) => !prev)}
            onExportCsv={handleExportLedgerCsv}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
