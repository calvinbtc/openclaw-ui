import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { UsageLogEntry } from '@/lib/usage-types'
import { cn } from '@/lib/utils'

export type LedgerSortKey = 'timestamp' | 'totalTokens' | 'totalCost' | 'latencyMs'
export type LedgerSortOrder = 'asc' | 'desc'

interface UsageLedgerTableProps {
  items: UsageLogEntry[]
  totalCount: number
  partialCount: number
  offset: number
  limit: number
  hasMore: boolean
  loading?: boolean
  sortBy: LedgerSortKey
  sortOrder: LedgerSortOrder
  onSortChange: (key: LedgerSortKey) => void
  onPageChange: (offset: number) => void
  onPageSizeChange: (limit: number) => void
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

function SortableHeader({
  label,
  sortKey,
  activeKey,
  order,
  onClick,
  className,
}: {
  label: string
  sortKey: LedgerSortKey
  activeKey: LedgerSortKey
  order: LedgerSortOrder
  onClick: (key: LedgerSortKey) => void
  className?: string
}) {
  const Icon = activeKey === sortKey ? (order === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <button
      type="button"
      className={cn('inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground', className)}
      onClick={() => onClick(sortKey)}
    >
      <span>{label}</span>
      <Icon className="h-3.5 w-3.5" />
    </button>
  )
}

export function UsageLedgerTable({
  items,
  totalCount,
  partialCount,
  offset,
  limit,
  hasMore,
  loading = false,
  sortBy,
  sortOrder,
  onSortChange,
  onPageChange,
  onPageSizeChange,
  onExportCsv,
}: UsageLedgerTableProps) {
  const pageStart = totalCount === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + items.length, totalCount)

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="text-base">明细台账</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">按时间 / Token / 成本 / 延迟排序，支持分页查看高成本明细项</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="secondary" className="text-[10px]">
              当前 {pageStart}-{pageEnd} / 共 {totalCount}
            </Badge>
            <Badge variant={partialCount > 0 ? 'warning' : 'secondary'} className="text-[10px]">
              partial {partialCount}
            </Badge>
            <select
              className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/50"
              value={String(limit)}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
            >
              <option value="20">20 / 页</option>
              <option value="50">50 / 页</option>
              <option value="100">100 / 页</option>
            </select>
            <Button variant="outline" size="sm" onClick={onExportCsv}>
              导出当前页
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[1120px] text-sm">
            <thead className="bg-muted/40">
              <tr className="border-b">
                <th className="px-4 py-3 text-left">
                  <SortableHeader label="时间" sortKey="timestamp" activeKey={sortBy} order={sortOrder} onClick={onSortChange} />
                </th>
                <th className="px-4 py-3 text-left">会话</th>
                <th className="px-4 py-3 text-left">Agent</th>
                <th className="px-4 py-3 text-left">模型</th>
                <th className="px-4 py-3 text-left">事件</th>
                <th className="px-4 py-3 text-right">输入</th>
                <th className="px-4 py-3 text-right">输出</th>
                <th className="px-4 py-3 text-right">
                  <SortableHeader label="总 Token" sortKey="totalTokens" activeKey={sortBy} order={sortOrder} onClick={onSortChange} className="justify-end w-full" />
                </th>
                <th className="px-4 py-3 text-right">
                  <SortableHeader label="总成本" sortKey="totalCost" activeKey={sortBy} order={sortOrder} onClick={onSortChange} className="justify-end w-full" />
                </th>
                <th className="px-4 py-3 text-right">
                  <SortableHeader label="延迟" sortKey="latencyMs" activeKey={sortBy} order={sortOrder} onClick={onSortChange} className="justify-end w-full" />
                </th>
                <th className="px-4 py-3 text-left">标记</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-sm text-muted-foreground">
                    {loading ? '正在加载台账…' : '暂无台账数据'}
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={`${item.source}-${item.sessionKey}-${item.timestamp}-${item.eventType}`} className="border-b last:border-0 hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{formatTimestamp(item.timestamp)}</td>
                    <td className="px-4 py-3">
                      <div className="max-w-[16rem]">
                        <p className="truncate font-medium">{item.label || item.sessionKey}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{item.sessionKey}</p>
                      </div>
                    </td>
                    <td className="px-4 py-3">{item.agentId}</td>
                    <td className="px-4 py-3">
                      <div className="max-w-[14rem] truncate">{[item.provider, item.model].filter(Boolean).join(' / ') || 'unknown'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <Badge variant="secondary" className="text-[10px]">{item.eventType}</Badge>
                        {item.content ? <p className="max-w-[16rem] truncate text-[11px] text-muted-foreground">{item.content}</p> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">{item.inputTokens.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{item.outputTokens.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right font-medium">{item.totalTokens.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right font-medium">{formatUsdShort(item.totalCost)}</td>
                    <td className="px-4 py-3 text-right">{item.latencyMs != null ? `${Math.round(item.latencyMs)}ms` : '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1 flex-wrap">
                        {item.partial ? <Badge variant="warning" className="text-[10px]">partial</Badge> : null}
                        <Badge variant="outline" className="text-[10px]">{item.source === 'gateway-log' ? 'log' : 'derived'}</Badge>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-muted-foreground">
            {loading ? '正在同步台账数据…' : `当前显示 ${pageStart}-${pageEnd} 条，便于快速定位高成本与高延迟条目`}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={offset === 0 || loading} onClick={() => onPageChange(Math.max(0, offset - limit))}>
              上一页
            </Button>
            <Button variant="outline" size="sm" disabled={!hasMore || loading} onClick={() => onPageChange(offset + limit)}>
              下一页
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
