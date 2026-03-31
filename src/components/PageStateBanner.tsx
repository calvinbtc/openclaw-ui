import { type ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

type BannerTone = 'draft' | 'runtime' | 'readonly' | 'mixed'

interface BannerBadge {
  label: string
  tone?: BannerTone
}

interface PageStateBannerProps {
  title: string
  description: ReactNode
  badges?: BannerBadge[]
  currentLimit?: string | null
  lastChange?: string | null
  emphasized?: boolean
  actions?: ReactNode
}

function badgeClass(tone: BannerTone | undefined): string {
  switch (tone) {
    case 'draft':
      return 'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300'
    case 'runtime':
      return 'bg-sky-500/10 text-sky-700 border-sky-500/25 dark:text-sky-300'
    case 'readonly':
      return 'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:text-rose-300'
    case 'mixed':
      return 'bg-violet-500/10 text-violet-700 border-violet-500/25 dark:text-violet-300'
    default:
      return ''
  }
}

export function PageStateBanner({
  title,
  description,
  badges = [],
  currentLimit,
  lastChange,
  emphasized = false,
  actions,
}: PageStateBannerProps) {
  return (
    <Card
      className={cn(
        'border-dashed',
        emphasized ? 'border-amber-500/40 bg-amber-500/5' : 'border-border/60',
      )}
    >
      <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-medium">{title}</p>
            {badges.map((item) => (
              <Badge
                key={`${item.label}-${item.tone ?? 'default'}`}
                variant="outline"
                className={cn('text-[10px]', badgeClass(item.tone))}
              >
                {item.label}
              </Badge>
            ))}
          </div>
          <div className="text-muted-foreground text-xs mt-1">
            {description}
          </div>
          {currentLimit ? (
            <p className="text-muted-foreground text-xs mt-1">
              当前限制：{currentLimit}
            </p>
          ) : null}
          {lastChange ? (
            <p className="text-muted-foreground text-xs mt-1">
              最近一次变更：{lastChange}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex gap-2 flex-wrap">
            {actions}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
