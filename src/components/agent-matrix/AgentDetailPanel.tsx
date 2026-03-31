import { Bot, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AgentDetailBoundaryTab } from '@/components/agent-matrix/AgentDetailBoundaryTab'
import { AgentDetailInfoTab } from '@/components/agent-matrix/AgentDetailInfoTab'
import { AgentDetailModelTab } from '@/components/agent-matrix/AgentDetailModelTab'
import { AgentDetailPromptTab } from '@/components/agent-matrix/AgentDetailPromptTab'
import { AgentDetailTaskTab } from '@/components/agent-matrix/AgentDetailTaskTab'
import { type AgentInfo, type AgentProfileDraft, type AgentProfileSaveMode, type ApiModelRow, type BoundaryPermission, type GatewaySessionRow } from '@/lib/agent-matrix'
import { renderAgentIdentity, statusConfig, visualThemeClasses } from '@/lib/agent-matrix-ui'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

interface SaveResult {
  ok: boolean
  error?: string
  savedMode?: 'remote_file' | 'local_draft'
  savedText?: string
  fileName?: string
}

interface AgentDetailPanelProps {
  agent: AgentInfo
  allAgents: AgentInfo[]
  sessions: GatewaySessionRow[]
  onClose: () => void
  modelsGrouped: { provider: string; models: ApiModelRow[] }[]
  onRefresh: () => Promise<void>
  onMainSessionModelApplied: (fullModel: string) => void
  savedProfile?: AgentProfileDraft
  profileSaveMode: AgentProfileSaveMode
  savedPrompt?: string
  savedBoundaries: BoundaryPermission[]
  onSaveProfile: (agentId: string, profile: AgentProfileDraft, summary: string) => Promise<SaveResult>
  onSavePrompt: (agentId: string, prompt: string, summary: string, fileName: string) => Promise<SaveResult>
  onCopyPromptToLocalDraft?: (agentId: string, text: string) => void
  onSaveBoundaries: (agentId: string, boundaries: BoundaryPermission[], summary: string) => Promise<SaveResult>
  onTogglePause: (agent: AgentInfo) => void
  onDelete: (agent: AgentInfo) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentDetailPanel({
  agent,
  allAgents,
  sessions,
  onClose,
  modelsGrouped,
  onRefresh,
  onMainSessionModelApplied,
  savedProfile,
  profileSaveMode,
  savedPrompt,
  savedBoundaries,
  onSaveProfile,
  onSavePrompt,
  onCopyPromptToLocalDraft,
  onSaveBoundaries,
  onTogglePause,
  onDelete,
  mutationBlocked,
  mutationBlockedText,
}: AgentDetailPanelProps) {
  const sc = statusConfig[agent.status]
  const theme = visualThemeClasses(agent.profileTheme)
  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-lg bg-card border-l shadow-xl z-50 flex flex-col">
      <div className="flex items-center justify-between gap-3 p-4 border-b">
        <div className="flex items-center gap-3 min-w-0">
          <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center text-base font-semibold', sc.color, theme.icon)}>
            {agent.profileEmoji || agent.profileAvatar ? (
              <span>{renderAgentIdentity(agent)}</span>
            ) : (
              <Bot className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-bold truncate">{agent.name}</h2>
            <p className="text-xs text-muted-foreground truncate">{agent.role}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <Tabs defaultValue="info" className="w-full">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-4 h-auto py-1 flex-wrap">
            {[
              { v: 'info', l: '基本信息' },
              { v: 'task', l: '发起任务' },
              { v: 'model', l: '模型切换' },
              { v: 'prompt', l: '人设工作台' },
              { v: 'boundary', l: '权限边界' },
            ].map((t) => (
              <TabsTrigger key={t.v} value={t.v} className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-2.5 px-3 text-xs">
                {t.l}
              </TabsTrigger>
            ))}
          </TabsList>
          <AgentDetailInfoTab
            agent={agent}
            savedProfile={savedProfile}
            profileSaveMode={profileSaveMode}
            onSaveProfile={onSaveProfile}
            onTogglePause={onTogglePause}
            onDelete={onDelete}
            mutationBlocked={mutationBlocked}
            mutationBlockedText={mutationBlockedText}
          />

          <AgentDetailTaskTab
            agent={agent}
            allAgents={allAgents}
            sessions={sessions}
            onRefresh={onRefresh}
            mutationBlocked={mutationBlocked}
            mutationBlockedText={mutationBlockedText}
          />

          <AgentDetailModelTab
            agent={agent}
            modelsGrouped={modelsGrouped}
            onRefresh={onRefresh}
            onMainSessionModelApplied={onMainSessionModelApplied}
            mutationBlocked={mutationBlocked}
            mutationBlockedText={mutationBlockedText}
          />

          <AgentDetailPromptTab
            agent={agent}
            savedPrompt={savedPrompt}
            onSavePrompt={onSavePrompt}
            onCopyPromptToLocalDraft={onCopyPromptToLocalDraft}
            mutationBlocked={mutationBlocked}
            mutationBlockedText={mutationBlockedText}
          />

          <AgentDetailBoundaryTab
            agent={agent}
            savedBoundaries={savedBoundaries}
            onSaveBoundaries={onSaveBoundaries}
            mutationBlocked={mutationBlocked}
            mutationBlockedText={mutationBlockedText}
          />
        </Tabs>
      </div>
    </div>
  )
}
