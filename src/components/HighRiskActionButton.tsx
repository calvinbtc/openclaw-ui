import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type ButtonVariant = ComponentProps<typeof Button>['variant']
type ButtonSize = ComponentProps<typeof Button>['size']

interface HighRiskActionButtonProps {
  idleLabel: string
  confirmLabel: string
  busyLabel: string
  riskText: string
  riskLabel?: string
  riskMeta?: string
  onConfirm: () => void | Promise<void>
  loading?: boolean
  disabled?: boolean
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
  tone?: 'warning' | 'danger'
  icon?: ReactNode
}

export function HighRiskActionButton({
  idleLabel,
  confirmLabel,
  busyLabel,
  riskText,
  riskLabel,
  riskMeta,
  onConfirm,
  loading = false,
  disabled = false,
  variant = 'outline',
  size = 'sm',
  className,
  tone = 'warning',
  icon,
}: HighRiskActionButtonProps) {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (loading || disabled) setArmed(false)
  }, [disabled, loading])

  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 6000)
    return () => window.clearTimeout(timer)
  }, [armed])

  const helperClass = tone === 'danger'
    ? 'text-rose-600 dark:text-rose-400'
    : 'text-amber-600 dark:text-amber-400'
  const helperBoxClass = tone === 'danger'
    ? 'border-rose-500/30 bg-rose-500/5'
    : 'border-amber-500/30 bg-amber-500/5'
  const helperBadgeClass = tone === 'danger'
    ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
  const resolvedRiskLabel = riskLabel ?? (tone === 'danger' ? '不可逆风险' : '请再次确认')

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={disabled || loading}
        onClick={() => {
          if (loading || disabled) return
          if (!armed) {
            setArmed(true)
            return
          }
          setArmed(false)
          void onConfirm()
        }}
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            {busyLabel}
          </>
        ) : (
          <>
            {icon ? <span className="mr-2 inline-flex shrink-0">{icon}</span> : null}
            {armed ? confirmLabel : idleLabel}
          </>
        )}
      </Button>
      {armed ? (
        <div className={cn('rounded-md border px-2.5 py-2', helperBoxClass)}>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className={cn('inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium', helperBadgeClass)}>
              {resolvedRiskLabel}
            </span>
            {riskMeta ? (
              <span className="text-[10px] text-muted-foreground">
                {riskMeta}
              </span>
            ) : null}
          </div>
          <p className={cn('text-[11px] whitespace-pre-line', helperClass)}>
            {riskText}
          </p>
        </div>
      ) : null}
    </div>
  )
}
