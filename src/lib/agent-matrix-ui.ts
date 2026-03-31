import type { ElementType } from 'react'
import { ArrowRightLeft, Clock, Hand, Zap } from 'lucide-react'
import { hierarchyLabel, type AgentInfo, type AgentStatus, type AgentVisualTheme, type TriggerType } from '@/lib/agent-matrix'

export const statusConfig: Record<AgentStatus, { label: string; color: string; dotColor: string }> = {
  working: { label: '工作中', color: 'text-emerald-600 bg-emerald-500/10', dotColor: 'bg-emerald-500' },
  idle: { label: '空闲', color: 'text-gray-500 bg-gray-500/10', dotColor: 'bg-gray-400' },
  waiting: { label: '等待中', color: 'text-amber-600 bg-amber-500/10', dotColor: 'bg-amber-500' },
  error: { label: '异常', color: 'text-rose-600 bg-rose-500/10', dotColor: 'bg-rose-500' },
  paused: { label: '已暂停', color: 'text-blue-600 bg-blue-500/10', dotColor: 'bg-blue-400' },
}

export const triggerIcons: Record<TriggerType, { icon: ElementType; label: string }> = {
  manual: { icon: Hand, label: '手动触发' },
  scheduled: { icon: Clock, label: '定时触发' },
  event: { icon: Zap, label: '事件触发' },
  delegated: { icon: ArrowRightLeft, label: '父级委派' },
}

export function visualThemeClasses(theme: AgentVisualTheme): {
  card: string
  icon: string
  badge: string
  panel: string
} {
  switch (theme) {
    case 'emerald':
      return {
        card: 'border-emerald-500/30 bg-emerald-500/[0.03]',
        icon: 'bg-emerald-500/15 text-emerald-700',
        badge: 'bg-emerald-500/10 text-emerald-700',
        panel: 'bg-emerald-500/10 border-emerald-500/30',
      }
    case 'violet':
      return {
        card: 'border-violet-500/30 bg-violet-500/[0.03]',
        icon: 'bg-violet-500/15 text-violet-700',
        badge: 'bg-violet-500/10 text-violet-700',
        panel: 'bg-violet-500/10 border-violet-500/30',
      }
    case 'amber':
      return {
        card: 'border-amber-500/30 bg-amber-500/[0.03]',
        icon: 'bg-amber-500/15 text-amber-700',
        badge: 'bg-amber-500/10 text-amber-700',
        panel: 'bg-amber-500/10 border-amber-500/30',
      }
    case 'rose':
      return {
        card: 'border-rose-500/30 bg-rose-500/[0.03]',
        icon: 'bg-rose-500/15 text-rose-700',
        badge: 'bg-rose-500/10 text-rose-700',
        panel: 'bg-rose-500/10 border-rose-500/30',
      }
    case 'slate':
      return {
        card: 'border-slate-500/30 bg-slate-500/[0.03]',
        icon: 'bg-slate-500/15 text-slate-700',
        badge: 'bg-slate-500/10 text-slate-700',
        panel: 'bg-slate-500/10 border-slate-500/30',
      }
    default:
      return {
        card: '',
        icon: '',
        badge: 'bg-muted text-foreground',
        panel: 'bg-muted/50 border-border',
      }
  }
}

export function renderAgentIdentity(agent: Pick<AgentInfo, 'profileEmoji' | 'profileAvatar' | 'name'>) {
  if (agent.profileEmoji) return agent.profileEmoji
  if (agent.profileAvatar) return agent.profileAvatar
  const fallback = agent.name.trim().slice(0, 1)
  return fallback || 'A'
}

export { hierarchyLabel }
