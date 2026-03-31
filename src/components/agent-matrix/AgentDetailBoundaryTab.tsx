import { useCallback, useEffect, useMemo, useState } from 'react'
import { Settings2, Shield } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { TabsContent } from '@/components/ui/tabs'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { SaveCheckPanel } from '@/components/SaveCheckPanel'
import { SaveStateNotice } from '@/components/SaveStateNotice'
import { inspectBoundaryDraft, type AgentInfo, type BoundaryPermission } from '@/lib/agent-matrix'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

interface SaveResult {
  ok: boolean
  error?: string
}

interface AgentDetailBoundaryTabProps {
  agent: AgentInfo
  savedBoundaries: BoundaryPermission[]
  onSaveBoundaries: (agentId: string, boundaries: BoundaryPermission[], summary: string) => Promise<SaveResult>
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentDetailBoundaryTab({
  agent,
  savedBoundaries,
  onSaveBoundaries,
  mutationBlocked,
  mutationBlockedText,
}: AgentDetailBoundaryTabProps) {
  const [boundaries, setBoundaries] = useState<BoundaryPermission[]>(savedBoundaries)
  const [boundarySaving, setBoundarySaving] = useState(false)
  const [boundarySaveError, setBoundarySaveError] = useState<string | null>(null)
  const [boundarySavedSummary, setBoundarySavedSummary] = useState<string | null>(null)
  const hasBoundaryDraft = savedBoundaries.length > 0

  const boundaryDraftCheck = useMemo(
    () => inspectBoundaryDraft(savedBoundaries, boundaries),
    [boundaries, savedBoundaries],
  )
  const boundaryDirty = useMemo(
    () => JSON.stringify(savedBoundaries) !== JSON.stringify(boundaries),
    [boundaries, savedBoundaries],
  )

  useEffect(() => {
    setBoundaries(savedBoundaries)
  }, [savedBoundaries, agent.id])

  useEffect(() => {
    if (boundaryDirty) {
      setBoundarySaveError(null)
      setBoundarySavedSummary(null)
    }
  }, [boundaryDirty])

  const handleBoundarySave = useCallback(async () => {
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setBoundarySaving(true)
    setBoundarySaveError(null)
    const result = await onSaveBoundaries(agent.id, boundaries, boundaryDraftCheck.summary)
    if (result.ok) {
      setBoundarySavedSummary(boundaryDraftCheck.summary)
    } else {
      setBoundarySaveError(result.error || '保存失败')
    }
    setBoundarySaving(false)
  }, [agent.id, boundaries, boundaryDraftCheck.summary, mutationBlocked, mutationBlockedText, onSaveBoundaries])

  return (
    <TabsContent value="boundary" className="p-4 space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <Shield className="w-4 h-4 text-primary" />
        <p className="text-sm font-medium">权限边界配置</p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="warning" className="text-[10px]">本地草稿</Badge>
        <span className="text-[11px] text-muted-foreground">
          {hasBoundaryDraft
            ? '当前权限边界来自面板本地草稿，仅影响控制面板展示与后续整理。'
            : '当前权限边界仍是面板侧草稿配置，尚未接入网关原生权限模型。'}
        </span>
      </div>
      <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
        当前不会把这些开关直接写入 OpenClaw 的真实权限系统；它们主要用于后续治理和本地管理参考。
      </div>
      {boundaries.map((perm) => (
        <div key={perm.label} className="flex items-center justify-between p-3 rounded-lg border">
          <div>
            <p className="text-sm font-medium">{perm.label}</p>
            <p className="text-xs text-muted-foreground">{perm.value}</p>
          </div>
          <button
            type="button"
            onClick={() => setBoundaries((prev) => prev.map((item) => (
              item.label === perm.label ? { ...item, enabled: !item.enabled } : item
            )))}
            className={cn(
              'w-9 h-5 rounded-full flex items-center transition-colors cursor-pointer',
              perm.enabled ? 'bg-emerald-500 justify-end' : 'bg-muted justify-start',
            )}
          >
            <div className="w-4 h-4 rounded-full bg-white shadow mx-0.5" />
          </button>
        </div>
      ))}
      <HighRiskActionButton
        className="w-full"
        size="sm"
        idleLabel="保存到本地草稿"
        confirmLabel="确认保存"
        busyLabel="保存中…"
        riskLabel="本地草稿"
        riskText={[
          `将保存 Agent「${agent.name}」的权限边界本地草稿。`,
          `变更摘要：${boundaryDraftCheck.summary}`,
          ...(boundaryDraftCheck.warnings.length > 0 ? [`注意事项：${boundaryDraftCheck.warnings.join('；')}`] : []),
        ].join('\n')}
        icon={<Settings2 className="w-3.5 h-3.5" />}
        loading={boundarySaving}
        disabled={mutationBlocked}
        onConfirm={handleBoundarySave}
      />
      <SaveStateNotice
        dirty={boundaryDirty}
        saving={boundarySaving}
        error={boundarySaveError}
        savedText={boundarySavedSummary ? `权限边界草稿已保存：${boundarySavedSummary}` : null}
        dirtyText="当前权限边界存在未保存更改；只有确认保存后才会写入面板本地草稿。"
        onRetry={() => void handleBoundarySave()}
      />
      <SaveCheckPanel
        successText="权限边界草稿可保存"
        warnings={boundaryDraftCheck.warnings}
        summary={boundaryDraftCheck.summary}
        className="rounded-lg border bg-muted/20 px-3 py-2 text-[11px] space-y-1"
      />
    </TabsContent>
  )
}
