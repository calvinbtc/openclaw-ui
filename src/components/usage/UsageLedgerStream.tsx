import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { UsageLogEntry } from '@/lib/usage-types'

interface UsageLedgerStreamProps {
  items: UsageLogEntry[]
  partialCount: number
  totalEvents: number
  highCostFirst: boolean
  onToggleHighCostFirst: () => void
  onExportCsv: () => void
}

function formatUsdShort(value: number, digits = 4) {
  return `$${value.toFixed(digits)}`
}

function formatTimestamp(value: string | number | null) {
  if (value == null) return '—'
  const parsed =
    typeof value === 'number'
      ? value
      : Number.isFinite(Number(value))
        ? Number(value)
        : Date.parse(value)
  if (Number.isFinite(parsed) && parsed > 0) {
    return new Date(parsed).toLocaleString('zh-CN')
  }
  return String(value)
}

function compactModelLabel(item: UsageLogEntry) {
  return [item.provider, item.model].filter(Boolean).join(' / ') || 'unknown'
}

export function UsageLedgerStream({
  items,
  partialCount,
  totalEvents,
  highCostFirst,
  onToggleHighCostFirst,
  onExportCsv,
}: UsageLedgerStreamProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="text-base">真实运营流水区</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">优先使用 `usage/logs`，字段不足时回退为可审查的会话摘要流水</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="secondary" className="text-[10px]">
              共 {totalEvents} 条
            </Badge>
            <Badge variant={partialCount > 0 ? 'warning' : 'secondary'} className="text-[10px]">
              partial {partialCount}
            </Badge>
            <Button variant={highCostFirst ? 'default' : 'outline'} size="sm" onClick={onToggleHighCostFirst}>
              {highCostFirst ? '已按高成本优先' : '切换高成本优先'}
            </Button>
            <Button variant="outline" size="sm" onClick={onExportCsv}>
              导出当前流水
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无流水数据</p>
          ) : (
            items.map((item) => (
              <div key={`${item.source}-${item.sessionKey}-${item.timestamp}-${item.eventType}`} className="rounded-xl border bg-background/60 p-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs text-muted-foreground">{formatTimestamp(item.timestamp)}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {item.eventType}
                      </Badge>
                      {item.partial ? (
                        <Badge variant="warning" className="text-[10px]">
                          partial
                        </Badge>
                      ) : null}
                      <Badge variant="outline" className="max-w-[14rem] truncate text-[10px]" title={item.sessionKey}>
                        {item.label || item.sessionKey}
                      </Badge>
                      <Badge variant="outline" className="max-w-[14rem] truncate text-[10px]" title={compactModelLabel(item)}>
                        {compactModelLabel(item)}
                      </Badge>
                      <Badge variant="outline" className="max-w-[10rem] truncate text-[10px]" title={item.agentId}>
                        {item.agentId}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-4 flex-wrap text-xs text-muted-foreground">
                      <span>
                        输入 <span className="font-medium text-foreground">{item.inputTokens.toLocaleString()}</span>
                      </span>
                      <span>
                        输出 <span className="font-medium text-foreground">{item.outputTokens.toLocaleString()}</span>
                      </span>
                      <span>
                        总量 <span className="font-medium text-foreground">{item.totalTokens.toLocaleString()}</span>
                      </span>
                      <span>
                        延迟 <span className="font-medium text-foreground">{item.latencyMs != null ? `${Math.round(item.latencyMs)}ms` : '—'}</span>
                      </span>
                      <span>
                        来源 <span className="font-medium text-foreground">{item.source === 'gateway-log' ? 'gateway log' : 'derived summary'}</span>
                      </span>
                    </div>
                    {item.content ? (
                      <p className="line-clamp-2 text-[11px] text-muted-foreground">{item.content}</p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold">{formatUsdShort(item.totalCost)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {item.totalTokens > 0 ? formatUsdShort((item.totalCost / item.totalTokens) * 1000) : '—'} / 1K
                    </p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  )
}
