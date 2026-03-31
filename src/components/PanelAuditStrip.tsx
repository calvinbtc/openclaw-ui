import { useMemo } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { usePanelAuditStore, type PanelAuditEntry } from '@/stores/panel-audit'

function toneClass(entry: PanelAuditEntry): string {
  switch (entry.level) {
    case 'danger':
      return 'border-rose-500/35 bg-rose-500/10 text-rose-950 dark:text-rose-100'
    case 'warning':
      return 'border-amber-500/35 bg-amber-500/10 text-amber-950 dark:text-amber-100'
    default:
      return 'border-border/70 bg-muted/40 text-foreground'
  }
}

function formatTs(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN')
  } catch {
    return ''
  }
}

/** 与 server `PanelAuditScope` 对齐，按需在各页挂载 */
export type PanelAuditStripScope =
  | 'usage'
  | 'persona'
  | 'config'
  | 'skills'
  | 'session'
  | 'cron'
  | 'control'
  | 'panel'
  | 'policy'
  | 'intervention'
  | 'rpc'

interface PanelAuditStripProps {
  scope: PanelAuditStripScope
  /** 页面内说明 */
  label?: string
}

export function PanelAuditStrip({ scope, label }: PanelAuditStripProps) {
  const entries = usePanelAuditStore((s) => s.entries)
  const dismiss = usePanelAuditStore((s) => s.dismiss)
  const latest = useMemo(() => entries.find((e) => e.scope === scope), [entries, scope])
  if (!latest) return null

  return (
    <div
      className={cn(
        'flex gap-3 rounded-lg border px-3 py-2.5 text-sm',
        toneClass(latest),
      )}
      role="status"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{latest.title}</span>
          <span className="text-[10px] opacity-70 tabular-nums">{formatTs(latest.ts)}</span>
          {latest.code ? (
            <span className="text-[10px] font-mono opacity-60">{latest.code}</span>
          ) : null}
        </div>
        {latest.detail ? <p className="text-xs opacity-90 leading-snug break-words">{latest.detail}</p> : null}
        {label ? <p className="text-[11px] opacity-70">{label}</p> : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0 text-current opacity-70 hover:opacity-100"
        aria-label="关闭此条提示"
        onClick={() => dismiss(latest.id)}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
