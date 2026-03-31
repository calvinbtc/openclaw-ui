import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts'

export interface UsageModelChartRow {
  name: string
  cost: number
  tokens: number
  calls: number
  color: string
}

interface UsageModelChartProps {
  rows: UsageModelChartRow[]
}

function formatUsdShort(value: number, digits = 4) {
  return `$${value.toFixed(digits)}`
}

export function UsageModelChart({ rows }: UsageModelChartProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">按模型成本柱状图</CardTitle>
        <p className="text-xs text-muted-foreground">按当前筛选范围展示成本最高的模型调用分布</p>
      </CardHeader>
      <CardContent>
        <div className="h-80">
          {rows.length === 0 ? (
            <p className="pt-24 text-center text-sm text-muted-foreground">暂无模型成本数据</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ left: 12, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                  tickFormatter={(value) => `$${Number(value).toFixed(2)}`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={140}
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, name: string, item) => {
                    if (name === '总成本') return [formatUsdShort(value), name]
                    const payload = item?.payload as UsageModelChartRow | undefined
                    if (!payload) return [String(value), name]
                    return [`${payload.calls} 次调用 · ${(payload.tokens / 1000).toFixed(1)}K Token`, '补充信息']
                  }}
                />
                <Bar dataKey="cost" name="总成本" radius={[0, 6, 6, 0]}>
                  {rows.map((row) => (
                    <Cell key={row.name} fill={row.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
