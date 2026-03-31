import type { CSSProperties } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'

export interface UsageAgentChartRow {
  id: string
  name: string
  tokens: number
  cost: number
  fill: string
}

interface UsageAgentChartProps {
  rows: UsageAgentChartRow[]
}

function formatUsd(value: number) {
  return `$${value.toFixed(2)}`
}

export function UsageAgentChart({ rows }: UsageAgentChartProps) {
  const maxTokens = Math.max(...rows.map((row) => row.tokens), 1)

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">按 Agent Token 占比</CardTitle>
        <p className="text-xs text-muted-foreground">同时显示占比图与明细条，便于定位高耗能 Agent</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-64">
          {rows.length === 0 ? (
            <p className="pt-24 text-center text-sm text-muted-foreground">暂无 Agent 用量</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={rows}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={90}
                  dataKey="tokens"
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  labelLine={false}
                >
                  {rows.map((row) => (
                    <Cell key={row.id} fill={row.fill} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => `${(value / 1000).toFixed(1)}K`} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="space-y-3">
          {[...rows]
            .sort((a, b) => b.tokens - a.tokens)
            .slice(0, 8)
            .map((row) => (
              <div key={row.id} className="flex items-center gap-3">
                <div className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.fill }} />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between text-sm">
                    <span className="truncate font-medium">{row.name}</span>
                    <span className="shrink-0 text-muted-foreground">{(row.tokens / 1000).toFixed(1)}K</span>
                  </div>
                  <Progress
                    value={(row.tokens / maxTokens) * 100}
                    className="mt-1 h-1.5"
                    indicatorClassName="transition-all"
                    style={{ '--tw-bg-opacity': 1, backgroundColor: row.fill } as CSSProperties}
                  />
                </div>
                <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">{formatUsd(row.cost)}</span>
              </div>
            ))}
        </div>
      </CardContent>
    </Card>
  )
}
