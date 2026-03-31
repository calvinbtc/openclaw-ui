import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ResponsiveContainer,
  ComposedChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  Bar,
  Area,
  Line,
} from 'recharts'

export interface UsageRealtimeChartPoint {
  label: string
  timestampLabel: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  cost: number
  cumulativeCost: number
}

interface UsageRealtimeChartProps {
  title: string
  subtitle: string
  data: UsageRealtimeChartPoint[]
  emptyText?: string
}

function formatUsdShort(value: number, digits = 4) {
  return `$${value.toFixed(digits)}`
}

export function UsageRealtimeChart({
  title,
  subtitle,
  data,
  emptyText = '暂无时序数据',
}: UsageRealtimeChartProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </CardHeader>
      <CardContent>
        <div className="h-80">
          {data.length === 0 ? (
            <p className="pt-24 text-center text-sm text-muted-foreground">{emptyText}</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="label" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} />
                <YAxis
                  yAxisId="tokens"
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                  tickFormatter={(value) => `${(Number(value) / 1000).toFixed(0)}K`}
                />
                <YAxis
                  yAxisId="cost"
                  orientation="right"
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                  tickFormatter={(value) => `$${Number(value).toFixed(2)}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, name: string) => {
                    if (name === '累计成本' || name === '区间成本') return [formatUsdShort(value), name]
                    return [`${(value / 1000).toFixed(1)}K`, name]
                  }}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.timestampLabel ? String(payload[0].payload.timestampLabel) : ''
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
                <Line
                  yAxisId="tokens"
                  type="monotone"
                  dataKey="totalTokens"
                  name="总 Token"
                  stroke="#8b5cf6"
                  strokeWidth={2}
                  dot={false}
                />
                <Area
                  yAxisId="cost"
                  type="monotone"
                  dataKey="cumulativeCost"
                  name="累计成本"
                  stroke="#f59e0b"
                  fill="hsl(38 92% 50% / 0.18)"
                  strokeWidth={2}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
