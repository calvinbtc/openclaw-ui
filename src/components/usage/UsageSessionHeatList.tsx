import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export interface UsageSessionHeatItem {
  key: string
  name: string
  model: string
  lastActivity: string
  tokens: number
  cost: number
}

interface UsageSessionHeatListProps {
  items: UsageSessionHeatItem[]
}

function formatUsdShort(value: number, digits = 4) {
  return `$${value.toFixed(digits)}`
}

export function UsageSessionHeatList({ items }: UsageSessionHeatListProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">当前最热会话列表</CardTitle>
        <p className="text-xs text-muted-foreground">按 Token 总量优先、最近活跃时间次序排列</p>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {items.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">暂无高热度会话</p>
          ) : (
            items.map((item, index) => (
              <div key={item.key} className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2">
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  HOT {index + 1}
                </Badge>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <Badge variant="secondary" className="max-w-[12rem] shrink-0 truncate text-[10px]" title={item.model}>
                      {item.model}
                    </Badge>
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">{item.lastActivity}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-medium">{(item.tokens / 1000).toFixed(1)}K</p>
                  <p className="text-[11px] text-muted-foreground">{formatUsdShort(item.cost)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  )
}
