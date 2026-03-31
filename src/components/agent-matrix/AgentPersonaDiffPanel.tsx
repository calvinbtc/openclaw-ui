import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { computeLineDiff, countDiffStats } from '@/lib/persona-text-diff'
import { cn } from '@/lib/utils'

interface AgentPersonaDiffPanelProps {
  beforeLabel: string
  afterLabel: string
  beforeText: string
  afterText: string
  /** 无差异时是否仍渲染折叠头 */
  showWhenClean?: boolean
  className?: string
}

export function AgentPersonaDiffPanel({
  beforeLabel,
  afterLabel,
  beforeText,
  afterText,
  showWhenClean = true,
  className,
}: AgentPersonaDiffPanelProps) {
  const [open, setOpen] = useState(true)
  const rows = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText])
  const stats = useMemo(() => countDiffStats(rows), [rows])
  const hasChange = stats.added > 0 || stats.removed > 0

  if (!hasChange && !showWhenClean) return null

  return (
    <div className={cn('rounded-lg border bg-muted/15 overflow-hidden', className)}>
      <Button
        type="button"
        variant="ghost"
        className="w-full h-auto py-2 px-3 rounded-none justify-between gap-2 hover:bg-muted/40"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="text-xs font-medium flex items-center gap-2">
          {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
          保存前 Diff
        </span>
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {hasChange ? `+${stats.added} / −${stats.removed} 行` : '无行级变更'}
        </span>
      </Button>
      {open ? (
        <div className="border-t max-h-48 overflow-auto text-[11px] font-mono leading-snug">
          <div className="grid grid-cols-2 gap-px bg-border sticky top-0 z-[1]">
            <div className="bg-muted/50 px-2 py-1 text-muted-foreground">{beforeLabel}</div>
            <div className="bg-muted/50 px-2 py-1 text-muted-foreground">{afterLabel}</div>
          </div>
          <div className="grid grid-cols-2">
            <div className="border-r border-border/60 min-h-[2rem]">
              {rows.map((r, i) =>
                r.type === 'add' ? (
                  <div key={`l-${i}`} className="min-h-[1.25rem] px-2 py-0.5 bg-transparent" />
                ) : (
                  <div
                    key={`l-${i}`}
                    className={cn(
                      'px-2 py-0.5 whitespace-pre-wrap break-all',
                      r.type === 'remove' ? 'bg-rose-500/15 text-rose-900 dark:text-rose-100' : 'text-foreground/80',
                    )}
                  >
                    {r.type === 'equal' ? r.text : r.text}
                  </div>
                ),
              )}
            </div>
            <div className="min-h-[2rem]">
              {rows.map((r, i) =>
                r.type === 'remove' ? (
                  <div key={`r-${i}`} className="min-h-[1.25rem] px-2 py-0.5 bg-transparent" />
                ) : (
                  <div
                    key={`r-${i}`}
                    className={cn(
                      'px-2 py-0.5 whitespace-pre-wrap break-all',
                      r.type === 'add' ? 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-100' : 'text-foreground/80',
                    )}
                  >
                    {r.text}
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
