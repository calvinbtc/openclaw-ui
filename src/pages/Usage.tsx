import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import {
  Coins,
  TrendingUp,
  AlertTriangle,
  Download,
  Calendar,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import {
  ComposedChart,
  Bar,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts'

const COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899']

type DailyCostRow = {
  date: string
  input: number
  output: number
  cacheRead?: number
  totalTokens?: number
  totalCost?: number
}

type UsageCostPayload = {
  updatedAt?: number
  days?: number
  daily?: DailyCostRow[]
}

type ModelUsageRow = {
  provider: string
  model: string
  count: number
  totals: {
    input: number
    output: number
    totalTokens: number
    totalCost: number
  }
}

type SessionUsage = {
  totalTokens: number
  totalCost: number
  input?: number
  output?: number
  cacheRead?: number
  dailyBreakdown?: { date: string; tokens?: number; cost?: number }[]
  dailyModelUsage?: { date: string }[]
  modelUsage?: ModelUsageRow[]
  toolUsage?: { totalCalls: number; tools: { name: string; count: number }[] }
  latency?: { avgMs?: number; p95Ms?: number }
}

type UsageSession = {
  key: string
  label?: string
  sessionId?: string
  agentId?: string
  channel?: string
  modelProvider?: string
  model?: string
  usage?: SessionUsage
}

type UsagePayload = {
  updatedAt?: number
  startDate?: string
  endDate?: string
  sessions?: UsageSession[]
}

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

function formatUsd(n: number): string {
  return `$${n.toFixed(2)}`
}

function formatUsdShort(n: number, digits = 3): string {
  return `$${n.toFixed(digits)}`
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

export default function Usage() {
  const [costPayload, setCostPayload] = useState<UsageCostPayload | null>(null)
  const [usagePayload, setUsagePayload] = useState<UsagePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const [cost, usage] = await Promise.all([api.usageCost(), api.usage()])
        if (!cancelled) {
          setCostPayload(cost as UsageCostPayload)
          setUsagePayload(usage as UsagePayload)
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : '加载失败')
          setCostPayload(null)
          setUsagePayload(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const daily = costPayload?.daily ?? []

  const todayDaily = daily.length > 0 ? daily[daily.length - 1] : null

  const weekSlice = useMemo(() => daily.slice(-7), [daily])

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

  const trendChartData = useMemo(
    () =>
      weekSlice.map((d) => ({
        dateLabel: d.date.length >= 10 ? d.date.slice(5) : d.date,
        date: d.date,
        inputTokens: d.input ?? 0,
        outputTokens: d.output ?? 0,
        cost: d.totalCost ?? 0,
      })),
    [weekSlice],
  )

  const sessions = usagePayload?.sessions ?? []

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
      { name: string; calls: number; tokens: number; cost: number }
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
            name: `${m.provider} / ${m.model}`,
            calls,
            tokens,
            cost,
          })
        }
      }
    }
    return Array.from(map.values())
  }, [sessions])

  const sortedStreamSessions = useMemo(() => {
    return [...sessions].sort((a, b) => {
      const da = sessionLastActivityDate(a)
      const db = sessionLastActivityDate(b)
      if (da !== db) return db.localeCompare(da)
      return (b.usage?.totalTokens ?? 0) - (a.usage?.totalTokens ?? 0)
    })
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

  const todayTokens = todayDaily
    ? todayDaily.totalTokens ??
      (todayDaily.input ?? 0) + (todayDaily.output ?? 0) + (todayDaily.cacheRead ?? 0)
    : 0
  const todayInput = todayDaily?.input ?? 0
  const todayOutput = todayDaily?.output ?? 0
  const todayCost = todayDaily?.totalCost ?? 0

  const summaryItems = [
    {
      l: '今日 Token',
      v: `${(todayTokens / 1000).toFixed(0)}K`,
      s: `输入 ${(todayInput / 1000).toFixed(0)}K / 输出 ${(todayOutput / 1000).toFixed(0)}K`,
      c: 'bg-primary/10 text-primary',
      icon: TrendingUp,
    },
    {
      l: '今日费用',
      v: formatUsd(todayCost),
      s: 'USD · 来自用量成本接口',
      c: 'bg-amber-500/10 text-amber-600',
      icon: Coins,
    },
    {
      l: '近 7 日总 Token',
      v: `${(weekTotals.tokens / 1000).toFixed(0)}K`,
      s: `费用 ${formatUsd(weekTotals.cost)}`,
      c: 'bg-violet-500/10 text-violet-500',
      icon: Calendar,
    },
    {
      l: '高消耗预警',
      v: highUsageCard.value,
      s: highUsageCard.subtitle,
      c: 'bg-rose-500/10 text-rose-500',
      icon: AlertTriangle,
    },
  ]

  const maxAgentTokens = Math.max(...agentUsageData.map((a) => a.tokens), 1)
  const modelCostSum = modelUsageData.reduce((s, m) => s + m.cost, 0) || 1

  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      summary: {
        todayTokens,
        todayCost,
        weekTokens: weekTotals.tokens,
        weekCost: weekTotals.cost,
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
        </div>
        <Button variant="outline" size="sm" onClick={handleExport}>
          <Download className="w-4 h-4 mr-2" /> 导出报表
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {summaryItems.map((item) => (
          <Card key={item.l}>
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">{item.l}</p>
                  <p className="text-2xl font-bold">{item.v}</p>
                  <p className="text-[11px] text-muted-foreground">{item.s}</p>
                </div>
                <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', item.c)}>
                  <item.icon className="w-5 h-5" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="trend" className="space-y-4">
        <TabsList>
          <TabsTrigger value="trend">趋势图</TabsTrigger>
          <TabsTrigger value="agent">按代理</TabsTrigger>
          <TabsTrigger value="model">按模型</TabsTrigger>
          <TabsTrigger value="stream">实时流水</TabsTrigger>
        </TabsList>

        <TabsContent value="trend">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">近 7 日 Token 用量与费用趋势</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-72">
                {trendChartData.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center pt-16">暂无日度成本数据</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trendChartData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                      <XAxis
                        dataKey="dateLabel"
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                      />
                      <YAxis
                        yAxisId="tokens"
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                        tickFormatter={(v) => `${(v / 1000).toFixed(0)}K`}
                      />
                      <YAxis
                        yAxisId="cost"
                        orientation="right"
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                        tickFormatter={(v) => `$${v}`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          border: '1px solid hsl(var(--border))',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                        formatter={(value: number, name: string) => {
                          if (name === '费用(USD)') return [formatUsdShort(value, 4), name]
                          return [`${(value / 1000).toFixed(1)}K`, name]
                        }}
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.date ? String(payload[0].payload.date) : ''
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar
                        yAxisId="tokens"
                        dataKey="inputTokens"
                        name="输入 Token"
                        fill="#3b82f6"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        yAxisId="tokens"
                        dataKey="outputTokens"
                        name="输出 Token"
                        fill="#10b981"
                        radius={[4, 4, 0, 0]}
                      />
                      <Area
                        yAxisId="cost"
                        type="monotone"
                        dataKey="cost"
                        name="费用(USD)"
                        stroke="#f59e0b"
                        fill="transparent"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="agent">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">各代理 Token 用量占比</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-64">
                  {agentUsageData.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center pt-24">暂无会话</p>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={agentUsageData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={90}
                          dataKey="tokens"
                          label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                          labelLine={false}
                        >
                          {agentUsageData.map((entry) => (
                            <Cell key={entry.id} fill={entry.fill} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value: number) => `${(value / 1000).toFixed(1)}K`} />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">各代理详细用量</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {[...agentUsageData]
                    .sort((a, b) => b.tokens - a.tokens)
                    .map((agent) => (
                      <div key={agent.id} className="flex items-center gap-3">
                        <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: agent.fill }} />
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between text-sm">
                            <span className="font-medium truncate">{agent.name}</span>
                            <span className="text-muted-foreground shrink-0">
                              {(agent.tokens / 1000).toFixed(1)}K
                            </span>
                          </div>
                          <Progress
                            value={(agent.tokens / maxAgentTokens) * 100}
                            className="h-1.5 mt-1"
                            indicatorClassName="transition-all"
                            style={
                              { '--tw-bg-opacity': 1, backgroundColor: agent.fill } as CSSProperties
                            }
                          />
                        </div>
                        <span className="text-xs text-muted-foreground shrink-0 w-16 text-right">
                          {formatUsd(agent.cost)}
                        </span>
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="model">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">各模型调用统计</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                {modelUsageData.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">暂无模型用量</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b">
                        <th className="text-left py-3 px-4 font-medium text-muted-foreground">模型</th>
                        <th className="text-right py-3 px-4 font-medium text-muted-foreground">调用次数</th>
                        <th className="text-right py-3 px-4 font-medium text-muted-foreground">Token 总量</th>
                        <th className="text-right py-3 px-4 font-medium text-muted-foreground">费用</th>
                        <th className="text-right py-3 px-4 font-medium text-muted-foreground">占比</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...modelUsageData]
                        .sort((a, b) => b.cost - a.cost)
                        .map((m, i) => (
                          <tr key={m.name} className="border-b last:border-0 hover:bg-muted/50">
                            <td className="py-3 px-4 font-medium flex items-center gap-2">
                              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                              {m.name}
                            </td>
                            <td className="py-3 px-4 text-right">{m.calls}</td>
                            <td className="py-3 px-4 text-right">{(m.tokens / 1000).toFixed(1)}K</td>
                            <td className="py-3 px-4 text-right font-medium">{formatUsd(m.cost)}</td>
                            <td className="py-3 px-4 text-right">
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
        </TabsContent>

        <TabsContent value="stream">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">实时 Token 消耗流水</CardTitle>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-xs text-muted-foreground">实时更新中</span>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {sortedStreamSessions.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">暂无会话流水</p>
                ) : (
                  sortedStreamSessions.map((entry) => {
                    const lastDate = sessionLastActivityDate(entry) || '—'
                    const label = sessionDisplayName(entry)
                    const model =
                      entry.model ??
                      (entry.usage?.modelUsage?.[0]
                        ? `${entry.usage.modelUsage[0].provider} / ${entry.usage.modelUsage[0].model}`
                        : '—')
                    const input = entry.usage?.input ?? 0
                    const output = entry.usage?.output ?? 0
                    const cost = entry.usage?.totalCost ?? 0
                    const lat = entry.usage?.latency
                    const latStr =
                      lat?.avgMs != null
                        ? `avg ${Math.round(lat.avgMs)}ms${lat.p95Ms != null ? ` · p95 ${Math.round(lat.p95Ms)}ms` : ''}`
                        : '—'
                    return (
                      <div
                        key={entry.key}
                        className="flex items-center gap-4 p-3 rounded-lg hover:bg-muted/50 text-sm transition-colors flex-wrap"
                      >
                        <span className="text-xs text-muted-foreground font-mono w-[5.5rem] shrink-0">
                          {lastDate}
                        </span>
                        <Badge variant="secondary" className="text-[10px] max-w-[10rem] justify-center shrink-0 truncate" title={label}>
                          {label}
                        </Badge>
                        <Badge variant="outline" className="text-[10px] max-w-[12rem] shrink-0 truncate" title={model}>
                          {model}
                        </Badge>
                        <div className="flex-1 flex items-center gap-4 text-xs text-muted-foreground min-w-[12rem]">
                          <span>
                            输入 <span className="text-foreground font-medium">{input.toLocaleString()}</span>
                          </span>
                          <span>
                            输出 <span className="text-foreground font-medium">{output.toLocaleString()}</span>
                          </span>
                          <span>
                            延迟 <span className="text-foreground font-medium">{latStr}</span>
                          </span>
                        </div>
                        <span className="text-xs font-medium w-16 text-right shrink-0">
                          {formatUsdShort(cost, 4)}
                        </span>
                      </div>
                    )
                  })
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
