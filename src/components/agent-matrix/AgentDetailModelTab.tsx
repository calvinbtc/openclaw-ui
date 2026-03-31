import { useEffect, useState } from 'react'
import { Loader2, MonitorCog } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TabsContent } from '@/components/ui/tabs'
import { type AgentInfo, type ApiModelRow } from '@/lib/agent-matrix'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

const MAIN_SESSION_KEY = 'agent:main:main'

function modelRowFullId(providerGroup: string, m: ApiModelRow): string {
  const p = (m.provider ?? providerGroup).trim() || providerGroup
  return `${p}/${m.id}`
}

interface AgentDetailModelTabProps {
  agent: AgentInfo
  modelsGrouped: { provider: string; models: ApiModelRow[] }[]
  onRefresh: () => Promise<void>
  onMainSessionModelApplied: (fullModel: string) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentDetailModelTab({
  agent,
  modelsGrouped,
  onRefresh,
  onMainSessionModelApplied,
  mutationBlocked,
  mutationBlockedText,
}: AgentDetailModelTabProps) {
  const isMainAgent = agent.id === 'main'
  const [selectedModelFull, setSelectedModelFull] = useState<string | null>(null)
  const [modelApplyLoading, setModelApplyLoading] = useState(false)
  const [modelApplyError, setModelApplyError] = useState<string | null>(null)
  const [modelApplySuccess, setModelApplySuccess] = useState<string | null>(null)

  useEffect(() => {
    setSelectedModelFull(null)
    setModelApplyError(null)
    setModelApplySuccess(null)
  }, [agent.id])

  return (
    <TabsContent value="model" className="p-4 space-y-4">
      <div className="p-3 rounded-lg border bg-primary/5">
        <p className="text-xs text-muted-foreground">{isMainAgent ? '当前模型（主会话运行态）' : '当前展示模型（Agent 当前视图）'}</p>
        <p className="text-sm font-semibold mt-1">{agent.provider} / {agent.model}</p>
      </div>
      <div className={cn('rounded-lg border px-3 py-2 text-[11px]', isMainAgent ? 'border-primary/20 bg-primary/5 text-muted-foreground' : 'border-amber-500/30 bg-amber-500/5 text-muted-foreground')}>
        {isMainAgent
          ? '当前能力是主 Agent 主会话的运行期模型切换，会调用 `sessions.patch`；它不会把所有 Agent 的默认模型持久化改写到网关配置。'
          : '当前版本只支持主 Agent 主会话的运行期模型切换。打开子 Agent 时，这里仅展示模型信息，不会直接改写该子 Agent 的持久化配置。'}
      </div>
      <div>
        <p className="text-sm font-medium mb-2">网关可用模型（按供应商）</p>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {modelsGrouped.length === 0 ? (
            <p className="text-xs text-muted-foreground px-1">暂无模型数据</p>
          ) : (
            modelsGrouped.map(({ provider, models }) => (
              <div key={provider} className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground px-1">{provider}</p>
                {models.map((m) => {
                  const label = m.name?.trim() ? m.name : m.id
                  const fullId = modelRowFullId(provider, m)
                  const isCurrent = agent.provider === provider && (agent.model === label || agent.model === m.id)
                  const isSelected = selectedModelFull != null && selectedModelFull === fullId
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedModelFull(fullId)
                        setModelApplyError(null)
                        setModelApplySuccess(null)
                      }}
                      className={cn(
                        'w-full text-left px-3 py-2 rounded-md text-sm hover:bg-accent transition-colors flex items-center justify-between',
                        isCurrent && 'bg-primary/10 text-primary font-medium',
                        isSelected && 'ring-1 ring-primary/50',
                      )}
                    >
                      <span className="truncate">{label}</span>
                      {isCurrent && <Badge variant="default" className="text-[10px] shrink-0">当前</Badge>}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>
      </div>
      {modelApplyError && <p className="text-xs text-destructive" role="alert">{modelApplyError}</p>}
      {modelApplySuccess && <p className="text-xs text-emerald-600 dark:text-emerald-400" role="status">{modelApplySuccess}</p>}
      <Button
        className="w-full"
        size="sm"
        disabled={mutationBlocked || !selectedModelFull || modelApplyLoading || !isMainAgent}
        onClick={() => {
          if (mutationBlocked) {
            setModelApplyError(mutationBlockedText)
            return
          }
          if (!selectedModelFull || !isMainAgent) return
          setModelApplyLoading(true)
          setModelApplyError(null)
          setModelApplySuccess(null)
          void (async () => {
            try {
              const res = (await api.sessionPatch(MAIN_SESSION_KEY, { model: selectedModelFull })) as { ok?: boolean; error?: string }
              if (res.ok === false) throw new Error(res.error || '模型切换失败')
              setModelApplySuccess('主会话运行期模型已切换')
              onMainSessionModelApplied(selectedModelFull)
              await onRefresh()
            } catch (e) {
              setModelApplyError(e instanceof Error ? e.message : '模型切换失败')
            } finally {
              setModelApplyLoading(false)
            }
          })()
        }}
      >
        {modelApplyLoading ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <MonitorCog className="w-3.5 h-3.5 mr-1.5" />}
        {isMainAgent ? '应用到主会话运行态' : '仅主 Agent 支持运行期切换'}
      </Button>
    </TabsContent>
  )
}
