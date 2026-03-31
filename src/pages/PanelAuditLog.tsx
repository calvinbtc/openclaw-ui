import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Download, Shield, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { api, type PanelAuditLedgerEntry } from '@/lib/api'
import { PANEL_AUDIT_SCOPE_ORDER, panelAuditScopeLabelZh } from '@/lib/panel-audit-ui'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/toast'

const SCOPE_FILTER_OPTIONS = [
  { value: '', label: '全部 scope' },
  ...PANEL_AUDIT_SCOPE_ORDER.map((s) => ({
    value: s,
    label: `${s} · ${panelAuditScopeLabelZh(s)}`,
  })),
]

function levelBadgeClass(level: string): string {
  if (level === 'danger') return 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
  if (level === 'warning') return 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
  return 'bg-sky-500/10 text-sky-800 dark:text-sky-200'
}

function formatTs(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '—'
  return new Date(ts).toLocaleString('zh-CN')
}

export default function PanelAuditLog() {
  const [entries, setEntries] = useState<PanelAuditLedgerEntry[]>([])
  const [ledgerPath, setLedgerPath] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [scope, setScope] = useState('')
  const [level, setLevel] = useState<'' | 'info' | 'warning' | 'danger'>('')
  const [limit, setLimit] = useState(200)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.auditLedger({
        limit,
        scope: scope || undefined,
        level: level || undefined,
      })
      if (!res.ok) throw new Error('加载失败')
      setEntries(res.data?.entries ?? [])
      setLedgerPath(res.data?.ledgerPath ?? '')
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载审计日志失败', 'error')
      setEntries([])
    } finally {
      setLoading(false)
    }
  }, [limit, scope, level])

  useEffect(() => {
    void load()
  }, [load])

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `panel-audit-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast('已导出当前列表 JSON', 'success')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Shield className="w-7 h-7 text-muted-foreground" />
            审计日志
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Node 侧持久化记录（JSONL），含用量/人设提示同源事件及配置、会话、RPC 等变更摘要；不含密钥明文。
          </p>
          {ledgerPath ? (
            <p className="text-[11px] text-muted-foreground mt-2 font-mono break-all">文件：{ledgerPath}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <select
            className="h-9 px-2 rounded-md border bg-background text-sm min-w-[200px]"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            {SCOPE_FILTER_OPTIONS.map((o) => (
              <option key={o.value || 'all'} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            className="h-9 px-2 rounded-md border bg-background text-sm min-w-[140px]"
            value={level}
            onChange={(e) => setLevel(e.target.value as typeof level)}
          >
            <option value="">全部 level</option>
            <option value="info">info · 信息</option>
            <option value="warning">warning · 警告</option>
            <option value="danger">danger · 严重</option>
          </select>
          <select
            className="h-9 px-2 rounded-md border bg-background text-sm"
            value={String(limit)}
            onChange={(e) => setLimit(Number(e.target.value))}
          >
            {[100, 200, 300, 500].map((n) => (
              <option key={n} value={n}>
                最近 {n} 条
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" disabled={loading || entries.length === 0} onClick={handleExport}>
            <Download className="w-4 h-4 mr-1.5" /> 导出 JSON
          </Button>
          <Button size="sm" disabled={loading} onClick={() => void load()}>
            {loading ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1.5" />}
            刷新
          </Button>
        </div>
      </div>

      <PanelAuditStrip
        scope="rpc"
        label="经 POST /api/rpc 的变更类调用会推送此 scope；下方表格为 JSONL 落库，二者可能有几毫秒至秒级时差。"
      />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">落库条目</CardTitle>
          <CardDescription>
            按时间倒序；可与上方 scope / level 组合筛选。大文件仅读取尾部约 8MB 解析，极长历史请直接打开 JSONL 文件。
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-12 justify-center">
              <Loader2 className="w-5 h-5 animate-spin" /> 加载中…
            </div>
          ) : entries.length === 0 ? (
            <p className="text-sm text-muted-foreground py-12 text-center">暂无记录或尚未产生审计事件</p>
          ) : (
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="p-2.5 w-44">时间</th>
                    <th className="p-2.5 w-24">scope</th>
                    <th className="p-2.5 w-20">level</th>
                    <th className="p-2.5 w-48">标题</th>
                    <th className="p-2.5">摘要</th>
                    <th className="p-2.5 w-36">code</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row, i) => (
                    <tr key={`${row.ts}-${i}`} className="border-b border-border/60 align-top hover:bg-muted/20">
                      <td className="p-2.5 text-[11px] text-muted-foreground whitespace-nowrap">{formatTs(row.ts)}</td>
                      <td className="p-2.5">
                        <Badge
                          variant="outline"
                          className="text-[10px] font-normal"
                          title={panelAuditScopeLabelZh(row.scope)}
                        >
                          {row.scope}
                        </Badge>
                      </td>
                      <td className="p-2.5">
                        <span className={cn('text-[10px] px-1.5 py-0.5 rounded font-medium', levelBadgeClass(row.level))}>
                          {row.level}
                        </span>
                      </td>
                      <td className="p-2.5 font-medium">{row.title}</td>
                      <td className="p-2.5 text-muted-foreground break-words max-w-xl">{row.detail}</td>
                      <td className="p-2.5 text-[11px] font-mono text-muted-foreground break-all">{row.code ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
