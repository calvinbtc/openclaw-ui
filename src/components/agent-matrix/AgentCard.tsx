import { Bot, MoreVertical } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import { type AgentInfo } from '@/lib/agent-matrix'
import { hierarchyLabel, renderAgentIdentity, statusConfig, triggerIcons, visualThemeClasses } from '@/lib/agent-matrix-ui'
import { cn } from '@/lib/utils'

const MAIN_SESSION_KEY = 'agent:main:main'

interface AgentCardProps {
  agent: AgentInfo
  onSelect: (agent: AgentInfo) => void
  menuOpenAgentId: string | null
  setMenuOpenAgentId: (id: string | null) => void
  onTogglePause: (agent: AgentInfo) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentCard({
  agent,
  onSelect,
  menuOpenAgentId,
  setMenuOpenAgentId,
  onTogglePause,
  mutationBlocked,
  mutationBlockedText,
}: AgentCardProps) {
  const sc = statusConfig[agent.status]
  const theme = visualThemeClasses(agent.profileTheme)
  const tc = triggerIcons[agent.triggerType]
  const menuOpen = menuOpenAgentId === agent.id

  return (
    <Card
      className={cn(
        'cursor-pointer hover:shadow-md transition-all group relative overflow-hidden',
        agent.status === 'working' && 'ring-1 ring-emerald-500/30',
        agent.status === 'error' && 'ring-1 ring-rose-500/30',
        theme.card,
      )}
      onClick={() => onSelect(agent)}
    >
      {agent.status === 'working' && (
        <div className="absolute inset-0 bg-emerald-500/5 animate-pulse_slow pointer-events-none" />
      )}
      <CardContent className="p-4 relative">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center text-sm font-semibold', sc.color, theme.icon)}>
              {agent.profileEmoji || agent.profileAvatar ? (
                <span>{renderAgentIdentity(agent)}</span>
              ) : (
                <Bot className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="font-semibold text-sm">{agent.name}</h3>
              <p className="text-[11px] text-muted-foreground">{agent.role}</p>
            </div>
          </div>
          <div className="relative shrink-0" data-agent-card-menu>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpenAgentId(menuOpen ? null : agent.id)
              }}
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </Button>
            {menuOpen && (
              <div
                className="absolute right-0 top-full mt-1 z-20 min-w-[128px] rounded-md border bg-popover py-1 shadow-md text-sm"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                  onClick={() => {
                    onSelect(agent)
                    setMenuOpenAgentId(null)
                  }}
                >
                  查看详情
                </button>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                  onClick={() => {
                    if (mutationBlocked) {
                      toast(mutationBlockedText, 'error')
                      setMenuOpenAgentId(null)
                      return
                    }
                    void (async () => {
                      try {
                        await api.sessionReset(MAIN_SESSION_KEY)
                        toast('会话已重置', 'success')
                      } catch {
                        toast('重置会话失败', 'error')
                      }
                      setMenuOpenAgentId(null)
                    })()
                  }}
                >
                  重置会话
                </button>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                  onClick={() => {
                    if (mutationBlocked) {
                      toast(mutationBlockedText, 'error')
                      setMenuOpenAgentId(null)
                      return
                    }
                    onTogglePause(agent)
                    setMenuOpenAgentId(null)
                  }}
                >
                  {agent.status === 'paused' ? '恢复' : '暂停'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-3">
          <Badge className={cn('text-[10px]', sc.color)}>
            <span className={cn('w-1.5 h-1.5 rounded-full mr-1', sc.dotColor)} />
            {sc.label}
          </Badge>
          <Badge variant={agent.hierarchyKind === 'main' ? 'success' : 'secondary'} className="text-[10px]">
            {hierarchyLabel(agent.hierarchyKind)}
          </Badge>
          <Badge variant="secondary" className="text-[10px]">
            <tc.icon className="w-2.5 h-2.5 mr-1" />
            {tc.label}
          </Badge>
          {(agent.profileEmoji || agent.profileAvatar) ? (
            <Badge className={cn('text-[10px]', theme.badge)}>
              {agent.profileEmoji || agent.profileAvatar}
            </Badge>
          ) : null}
        </div>

        <p className="text-xs text-muted-foreground mb-3 line-clamp-1">{agent.currentTask}</p>
        {agent.profileDescription ? (
          <p className="text-[11px] text-muted-foreground mb-3 line-clamp-2">{agent.profileDescription}</p>
        ) : null}

        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted-foreground">
            模型: <span className="text-foreground font-medium">{agent.model}</span>
          </span>
          <span className="text-muted-foreground">
            Token: <span className="text-foreground font-medium">{(agent.tokensToday / 1000).toFixed(1)}K</span>
          </span>
        </div>

        <div className="mt-3 space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-muted-foreground">上下文</span>
            <span className={cn(
              'font-medium',
              agent.contextUsage > 80 ? 'text-rose-500' : agent.contextUsage > 60 ? 'text-amber-500' : 'text-muted-foreground',
            )}>
              {agent.contextUsage}%
            </span>
          </div>
          <Progress
            value={agent.contextUsage}
            className="h-1.5"
            indicatorClassName={
              agent.contextUsage > 80 ? 'bg-rose-500' : agent.contextUsage > 60 ? 'bg-amber-500' : 'bg-emerald-500'
            }
          />
        </div>
      </CardContent>
    </Card>
  )
}
