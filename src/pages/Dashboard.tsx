import { useEffect, useState } from 'react'
import {
  Activity, Bot, Cpu, HardDrive, RefreshCw, Power, AlertTriangle,
  TrendingUp, TrendingDown, Zap, CheckCircle2, Clock, ArrowUpRight,
  CircleDollarSign, Wifi, WifiOff, ShieldAlert, Radio, Loader2,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useGatewayStore } from '@/stores/gateway'
import { Link } from 'react-router-dom'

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
    sessions, systemResources, updateAvailable, presence,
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

  useEffect(() => { refresh() }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        setTokenSummary((prev) => ({ ...prev, loading: true, error: null }))
        const usage = await api.usage() as {
          sessions?: Array<{
            key: string
            label?: string
            usage?: {
              totalTokens?: number
              totalCost?: number
              modelUsage?: Array<{ provider: string; model: string }>
            }
          }>
        }
        if (cancelled) return
        const sessionsList = usage.sessions ?? []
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
    setUpgradeLoading(true)
    setUpgradeFeedback(null)
    try {
      const res = (await api.updateRun()) as { ok?: boolean; error?: string }
      if (res.ok) {
        setUpgradeFeedback({ type: 'success', text: '升级任务已触发' })
        window.setTimeout(() => setUpgradeFeedback(null), 4000)
        await refresh()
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

  const channelCount = channelOrder.length
  const runningChannels = Object.values(channels).filter((c: any) => c?.running).length
  const sessionCount = sessions?.count ?? 0

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">系统总览</h1>
          <p className="text-sm text-muted-foreground mt-1">OpenClaw AI 员工团队运行状态一览</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
            <RefreshCw className={cn("w-4 h-4 mr-2", loading && "animate-spin")} />
            刷新
          </Button>
        </div>
      </div>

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
                <Button
                  variant="default"
                  size="sm"
                  className="h-7"
                  disabled={upgradeLoading}
                  onClick={() => void handleGatewayUpgrade()}
                >
                  {upgradeLoading && (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" aria-hidden />
                  )}
                  升级到 v{latestVersion}
                </Button>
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
          sub={agents.length > 0 ? `默认: ${agents.find((a: any) => a.isDefault)?.agentId ?? '-'}` : '无 Agent'}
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
          sub={sessions?.recent?.[0] ? `最近: ${sessions.recent[0].key.split(':').pop()}` : ''}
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
            <CardTitle className="text-base flex items-center gap-2">
              <Cpu className="w-4 h-4" /> 系统资源
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {res ? (
              <>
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
                  key={agent.agentId}
                  className="flex items-center gap-3 p-3 rounded-lg border bg-background hover:bg-accent/50 transition-colors"
                >
                  <div className={cn(
                    'w-2.5 h-2.5 rounded-full shrink-0',
                    agent.isDefault ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
                  )} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{agent.agentId}</span>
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
                <div key={i} className="p-3 rounded-lg border text-sm">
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
