import { type ReactNode } from 'react'
import { Download, RotateCcw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { PageStateBanner } from '@/components/PageStateBanner'

type BannerTone = 'draft' | 'runtime' | 'readonly' | 'mixed'

interface DraftWorkspaceBannerProps {
  title: string
  description: ReactNode
  badges: Array<{ label: string; tone?: BannerTone }>
  hasLocalDraft: boolean
  currentLimit?: string | null
  lastChange?: string | null
  importDisabled?: boolean
  onImport: () => void
  onExport: () => void
  onReset: () => void
  resetRiskText: string
  resetRiskMeta?: string
}

export function DraftWorkspaceBanner({
  title,
  description,
  badges,
  hasLocalDraft,
  currentLimit,
  lastChange,
  importDisabled = false,
  onImport,
  onExport,
  onReset,
  resetRiskText,
  resetRiskMeta,
}: DraftWorkspaceBannerProps) {
  return (
    <PageStateBanner
      title={title}
      emphasized={hasLocalDraft}
      badges={badges}
      description={description}
      currentLimit={currentLimit}
      lastChange={lastChange}
      actions={
        <>
          <Button variant="outline" size="sm" disabled={importDisabled} onClick={onImport}>
            <Upload className="w-4 h-4 mr-2" /> 导入草稿
          </Button>
          <Button variant="outline" size="sm" onClick={onExport}>
            <Download className="w-4 h-4 mr-2" /> 导出草稿
          </Button>
          <HighRiskActionButton
            variant="outline"
            size="sm"
            idleLabel="恢复网关数据"
            confirmLabel="确认恢复"
            busyLabel="恢复中…"
            riskLabel="草稿回退"
            riskMeta={resetRiskMeta}
            riskText={resetRiskText}
            icon={<RotateCcw className="w-4 h-4" />}
            disabled={!hasLocalDraft || importDisabled}
            onConfirm={onReset}
          />
        </>
      }
    />
  )
}
