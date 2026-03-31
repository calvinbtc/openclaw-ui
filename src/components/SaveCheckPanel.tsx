interface SaveCheckPanelProps {
  successText: string
  summary: string
  errors?: string[]
  warnings?: string[]
  currentLimit?: string | null
  className?: string
}

export function SaveCheckPanel({
  successText,
  summary,
  errors = [],
  warnings = [],
  currentLimit = null,
  className = 'rounded-lg border bg-muted/20 p-3 space-y-2',
}: SaveCheckPanelProps) {
  return (
    <div className={className}>
      <p className="text-sm font-medium">保存前检查</p>
      {errors.length > 0 ? (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          {errors.join('；')}
        </div>
      ) : (
        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
          {successText}
        </div>
      )}
      {warnings.length > 0 ? (
        <div className="text-[11px] text-amber-600 dark:text-amber-400">
          {warnings.join('；')}
        </div>
      ) : null}
      {currentLimit ? (
        <div className="text-[11px] text-amber-600 dark:text-amber-400">
          当前限制：{currentLimit}
        </div>
      ) : null}
      <div className="text-[11px] text-muted-foreground">
        变更摘要：{summary}
      </div>
    </div>
  )
}
