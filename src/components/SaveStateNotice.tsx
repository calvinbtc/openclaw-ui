import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface SaveStateNoticeProps {
  dirty: boolean
  saving?: boolean
  error?: string | null
  savedText?: string | null
  dirtyText?: string
  onRetry?: () => void | Promise<void>
}

export function SaveStateNotice({
  dirty,
  saving = false,
  error = null,
  savedText = null,
  dirtyText = '当前有未保存更改，关闭侧栏前请确认是否需要保留。',
  onRetry,
}: SaveStateNoticeProps) {
  if (saving) {
    return (
      <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[11px] text-sky-700 dark:text-sky-300">
        <div className="flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>保存中，请稍候…</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="break-all">保存失败：{error}</span>
          </div>
          {onRetry ? (
            <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void onRetry()}>
              <RotateCcw className="w-3 h-3 mr-1.5" /> 重试
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  if (dirty) {
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
        {dirtyText}
      </div>
    )
  }

  if (savedText) {
    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span className={cn('break-all')}>{savedText}</span>
        </div>
      </div>
    )
  }

  return null
}
