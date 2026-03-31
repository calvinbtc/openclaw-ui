import type { LucideIcon } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export interface UsageSummaryCardItem {
  key: string
  label: string
  value: string
  subtitle: string
  accentClassName: string
  icon: LucideIcon
}

interface UsageSummaryCardsProps {
  items: UsageSummaryCardItem[]
  columnsClassName: string
}

export function UsageSummaryCards({ items, columnsClassName }: UsageSummaryCardsProps) {
  return (
    <div className={cn('grid gap-4', columnsClassName)}>
      {items.map((item) => (
        <Card key={item.key}>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{item.label}</p>
                <p className="text-2xl font-bold">{item.value}</p>
                <p className="text-[11px] text-muted-foreground">{item.subtitle}</p>
              </div>
              <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', item.accentClassName)}>
                <item.icon className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
