import { AlertTriangle, BarChart2, Clock, DollarSign, User } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CostAnomalyItem } from '@/lib/usage-model-efficiency'

function formatUsdShort(n: number, digits = 3): string {
  return `$${n.toFixed(digits)}`
}

export interface CostInsightPick {
  label: string
  sub?: string
  value: string
  empty?: boolean
}

interface UsageCostInsightsProps {
  rangeLabel: string
  /** 单次调用均价最高（建议 calls≥2 过滤后） */
  topAvgCostPerCall: CostInsightPick
  /** 千 Token 最贵 */
  topCostPer1k: CostInsightPick
  /** 加权平均延迟最高 */
  topLatency: CostInsightPick
  /** 当前范围成本最高的 Agent */
  topAgentSpend: CostInsightPick
  anomalies: CostAnomalyItem[]
}

export function UsageCostInsights({
  rangeLabel,
  topAvgCostPerCall,
  topCostPer1k,
  topLatency,
  topAgentSpend,
  anomalies,
}: UsageCostInsightsProps) {
  const cards = [
    { icon: DollarSign, title: '单次调用均价最高', pick: topAvgCostPerCall, hint: '优先展示调用次数≥2 的模型，避免单次偶然高价' },
    { icon: BarChart2, title: '千 Token 成本最高', pick: topCostPer1k, hint: '总成本/总 Token×1000' },
    { icon: Clock, title: '加权平均延迟最高', pick: topLatency, hint: '会话级延迟按模型 Token 加权归因' },
    { icon: User, title: '最烧钱 Agent', pick: topAgentSpend, hint: '按会话 usage 汇总' },
  ] as const

  return (
    <Card>
      <CardHeader>
        <CardTitle>成本效率分析</CardTitle>
        <CardDescription>
          基于当前范围（{rangeLabel}）与会话级用量；单价与成本来自 Gateway 归一字段，面板不维护独立价目表。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ icon: Icon, title, pick, hint }) => (
            <div
              key={title}
              className="rounded-lg border border-border/60 bg-muted/20 p-3"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {title}
              </div>
              <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                {pick.empty ? '—' : pick.value}
              </p>
              {!pick.empty && pick.label && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={pick.label}>
                  {pick.label}
                </p>
              )}
              {pick.sub && (
                <p className="mt-1 text-[11px] text-muted-foreground/80">{pick.sub}</p>
              )}
              <p className="mt-2 text-[10px] leading-tight text-muted-foreground/70">{hint}</p>
            </div>
          ))}
        </div>

        {anomalies.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              异常成本提示（千 Token 成本显著高于同范围中位数）
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
              {anomalies.map((a) => (
                <li key={a.name}>
                  <span className="font-medium text-foreground">{a.name}</span>
                  {' — '}
                  {formatUsdShort(a.costPer1kTokens)}/1k tokens，约为中位数的{' '}
                  {a.medianRatio.toFixed(1)}×
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
