import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bot, Edit, Pause, Play, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TabsContent } from '@/components/ui/tabs'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { SaveCheckPanel } from '@/components/SaveCheckPanel'
import { SaveStateNotice } from '@/components/SaveStateNotice'
import {
  DEFAULT_CONTEXT_TOKENS,
  hierarchyLabel,
  inspectAgentProfileDraft,
  normalizeShortProfileText,
  normalizeVisualTheme,
  visualThemeLabel,
  type AgentInfo,
  type AgentProfileDraft,
  type AgentProfileSaveMode,
  type AgentVisualTheme,
} from '@/lib/agent-matrix'
import { renderAgentIdentity, statusConfig, triggerIcons, visualThemeClasses } from '@/lib/agent-matrix-ui'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

interface SaveResult {
  ok: boolean
  error?: string
}

interface AgentDetailInfoTabProps {
  agent: AgentInfo
  savedProfile?: AgentProfileDraft
  profileSaveMode: AgentProfileSaveMode
  onSaveProfile: (agentId: string, profile: AgentProfileDraft, summary: string) => Promise<SaveResult>
  onTogglePause: (agent: AgentInfo) => void
  onDelete: (agent: AgentInfo) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentDetailInfoTab({
  agent,
  savedProfile,
  profileSaveMode,
  onSaveProfile,
  onTogglePause,
  onDelete,
  mutationBlocked,
  mutationBlockedText,
}: AgentDetailInfoTabProps) {
  const sc = statusConfig[agent.status]
  const [displayName, setDisplayName] = useState(savedProfile?.name ?? agent.name)
  const [roleLabel, setRoleLabel] = useState(savedProfile?.roleLabel ?? agent.role)
  const [description, setDescription] = useState(savedProfile?.description ?? agent.profileDescription)
  const [emoji, setEmoji] = useState(savedProfile?.emoji ?? agent.profileEmoji)
  const [avatar, setAvatar] = useState(savedProfile?.avatar ?? agent.profileAvatar)
  const [profileTheme, setProfileTheme] = useState<AgentVisualTheme>(savedProfile?.theme ?? agent.profileTheme)
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null)
  const [profileSavedSummary, setProfileSavedSummary] = useState<string | null>(null)
  const previewTheme = visualThemeClasses(profileTheme)

  const profileBaseline = useMemo<AgentProfileDraft>(() => ({
    name: (savedProfile?.name ?? agent.name).trim() || agent.id,
    roleLabel: (savedProfile?.roleLabel ?? agent.role).trim(),
    description: (savedProfile?.description ?? agent.profileDescription).trim(),
    emoji: normalizeShortProfileText(savedProfile?.emoji ?? agent.profileEmoji),
    avatar: normalizeShortProfileText(savedProfile?.avatar ?? agent.profileAvatar),
    theme: normalizeVisualTheme(savedProfile?.theme ?? agent.profileTheme),
  }), [
    agent.id,
    agent.name,
    agent.profileAvatar,
    agent.profileDescription,
    agent.profileEmoji,
    agent.profileTheme,
    agent.role,
    savedProfile,
  ])

  const normalizedProfileDraft = useMemo<AgentProfileDraft>(() => ({
    name: displayName.trim() || agent.id,
    roleLabel: roleLabel.trim(),
    description: description.trim(),
    emoji: normalizeShortProfileText(emoji),
    avatar: normalizeShortProfileText(avatar),
    theme: normalizeVisualTheme(profileTheme),
  }), [agent.id, avatar, description, displayName, emoji, profileTheme, roleLabel])

  const profileDraftCheck = useMemo(
    () => inspectAgentProfileDraft(agent, savedProfile, normalizedProfileDraft),
    [agent, normalizedProfileDraft, savedProfile],
  )
  const profileDirty = useMemo(
    () => JSON.stringify(profileBaseline) !== JSON.stringify(normalizedProfileDraft),
    [normalizedProfileDraft, profileBaseline],
  )

  useEffect(() => {
    setDisplayName(savedProfile?.name ?? agent.name)
    setRoleLabel(savedProfile?.roleLabel ?? agent.role)
    setDescription(savedProfile?.description ?? agent.profileDescription)
    setEmoji(savedProfile?.emoji ?? agent.profileEmoji)
    setAvatar(savedProfile?.avatar ?? agent.profileAvatar)
    setProfileTheme(savedProfile?.theme ?? agent.profileTheme)
  }, [savedProfile, agent.id, agent.name, agent.role, agent.profileDescription, agent.profileEmoji, agent.profileAvatar, agent.profileTheme])

  useEffect(() => {
    setProfileSaveError(null)
    setProfileSavedSummary(null)
  }, [agent.id])

  useEffect(() => {
    if (profileDirty) {
      setProfileSaveError(null)
      setProfileSavedSummary(null)
    }
  }, [profileDirty])

  const handleProfileSave = useCallback(async () => {
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    if (profileDraftCheck.errors.length > 0) {
      toast(profileDraftCheck.errors.join('；'), 'error')
      return
    }
    setProfileSaving(true)
    setProfileSaveError(null)
    const result = await onSaveProfile(agent.id, normalizedProfileDraft, profileDraftCheck.summary)
    if (result.ok) {
      setProfileSavedSummary(profileDraftCheck.summary)
    } else {
      setProfileSaveError(result.error || '保存失败')
    }
    setProfileSaving(false)
  }, [
    agent.id,
    mutationBlocked,
    mutationBlockedText,
    normalizedProfileDraft,
    onSaveProfile,
    profileDraftCheck.errors,
    profileDraftCheck.summary,
  ])

  return (
    <TabsContent value="info" className="p-4 space-y-4">
      <div className="rounded-lg border p-4 space-y-3">
        <div>
          <p className="text-sm font-medium">基础信息</p>
          <p className="text-xs text-muted-foreground mt-1">
            当前优先尝试写入网关的 `IDENTITY.md`；若目标 Agent 不支持或网关拒绝，再自动回退为面板本地草稿。
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge
            variant={
              profileSaveMode === 'remote_identity'
                ? 'success'
                : profileSaveMode === 'local_draft'
                  ? 'warning'
                  : 'secondary'
            }
            className="text-[10px]"
          >
            {profileSaveMode === 'remote_identity'
              ? '最近一次已写远端 IDENTITY.md'
              : profileSaveMode === 'local_draft'
                ? '最近一次含本地草稿'
                : '最近一次保存状态未知'}
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            {profileSaveMode === 'remote_identity'
              ? '当前名称优先来自网关工作区身份文件'
              : profileSaveMode === 'local_draft'
                ? '当前基础信息包含面板本地草稿（角色标签/备注或远端回退）'
                : '尚未在本次面板会话中执行名称保存'}
          </span>
        </div>
        {mutationBlocked ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
            当前限制：{mutationBlockedText}
          </div>
        ) : null}
        <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
          存储策略：`显示名称` 会优先尝试写入网关 `IDENTITY.md`；`角色标签 / 备注 / 视觉资料` 目前仍主要保存在面板本地草稿。
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">显示名称</label>
          <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={`例如：${agent.id}`} />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">角色标签</label>
          <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={roleLabel} onChange={(e) => setRoleLabel(e.target.value)} placeholder="例如：需求分析 / 执行代理 / 审核代理" />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">备注说明</label>
          <textarea className="w-full min-h-20 p-3 rounded-lg border bg-background text-sm resize-y outline-none focus:ring-2 focus:ring-primary/50" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="用于补充该 Agent 的职责、分工或面板侧备注。" />
        </div>
        <div className={cn('rounded-lg border p-3 space-y-3', previewTheme.panel)}>
          <div className="flex items-center gap-3">
            <div className={cn('w-12 h-12 rounded-xl flex items-center justify-center text-lg font-semibold', sc.color, previewTheme.icon)}>
              {emoji || avatar ? <span>{emoji || avatar}</span> : <Bot className="w-5 h-5" />}
            </div>
            <div>
              <p className="text-sm font-medium">视觉名片预览</p>
              <p className="text-[11px] text-muted-foreground mt-1">
                当前会展示在 Agent 卡片与详情头部，便于快速区分不同代理。
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">Emoji 标识</label>
              <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={emoji} onChange={(e) => setEmoji(normalizeShortProfileText(e.target.value))} placeholder="例如：🤖" maxLength={4} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">Avatar 简写</label>
              <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={avatar} onChange={(e) => setAvatar(normalizeShortProfileText(e.target.value))} placeholder="例如：PM" maxLength={2} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">主题色</label>
            <select className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={profileTheme} onChange={(e) => setProfileTheme(normalizeVisualTheme(e.target.value))}>
              {(['default', 'emerald', 'violet', 'amber', 'rose', 'slate'] as AgentVisualTheme[]).map((item) => (
                <option key={item} value={item}>
                  {visualThemeLabel(item)}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[11px] text-muted-foreground">
            `Emoji` 与 `Avatar 简写` 可二选一；若同时填写，卡片优先显示 `Emoji`。
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <HighRiskActionButton
            size="sm"
            idleLabel="保存基础信息（名称远端优先）"
            confirmLabel="确认保存"
            busyLabel="保存中…"
            riskLabel="配置写入"
            riskMeta="名称会优先尝试写远端"
            riskText={[
              `将保存 Agent「${agent.name}」的基础信息。`,
              `变更摘要：${profileDraftCheck.summary}`,
              ...(profileDraftCheck.warnings.length > 0 ? [`注意事项：${profileDraftCheck.warnings.join('；')}`] : []),
            ].join('\n')}
            icon={<Edit className="w-3.5 h-3.5" />}
            loading={profileSaving}
            disabled={mutationBlocked}
            onConfirm={handleProfileSave}
          />
          <p className="text-[11px] text-muted-foreground break-all">Agent ID：{agent.id}</p>
        </div>
        <SaveStateNotice dirty={profileDirty} saving={profileSaving} error={profileSaveError} savedText={profileSavedSummary ? `基础信息已保存：${profileSavedSummary}` : null} dirtyText="当前基础信息存在未保存更改；名称会优先尝试写入网关，其余字段按能力写远端或落到本地草稿。" onRetry={() => void handleProfileSave()} />
        <SaveCheckPanel successText="基础字段校验通过" errors={profileDraftCheck.errors} warnings={profileDraftCheck.warnings} summary={profileDraftCheck.summary} className="rounded-lg border bg-muted/20 px-3 py-2 text-[11px] space-y-1" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[
          { l: '层级', v: hierarchyLabel(agent.hierarchyKind) },
          { l: '状态', v: sc.label },
          { l: '视觉主题', v: visualThemeLabel(agent.profileTheme) },
          { l: '卡片标识', v: agent.profileEmoji || agent.profileAvatar || '默认 Bot' },
          { l: '模型', v: `${agent.provider} / ${agent.model}` },
          { l: '触发方式', v: triggerIcons[agent.triggerType].label },
          { l: '累计运行', v: agent.uptime },
          { l: '今日 Token', v: `${agent.tokensToday.toLocaleString('zh-CN')}` },
          { l: '今日费用', v: `$${agent.costToday.toFixed(4)}` },
          { l: '上下文使用', v: `${agent.contextUsage}%（相对 ${(DEFAULT_CONTEXT_TOKENS / 1000).toFixed(0)}K）` },
          { l: '会话数', v: String(agent.sessionCount) },
          { l: '内存状态', v: agent.memoryStatus },
        ].map((item) => (
          <div key={item.l} className="p-3 rounded-lg bg-muted/50">
            <p className="text-[11px] text-muted-foreground">{item.l}</p>
            <p className="text-sm font-medium mt-0.5">{item.v}</p>
          </div>
        ))}
      </div>
      <div className="p-3 rounded-lg bg-muted/50">
        <p className="text-[11px] text-muted-foreground mb-1">当前任务</p>
        <p className="text-sm">{agent.currentTask}</p>
      </div>
      <div className="p-3 rounded-lg bg-muted/50">
        <p className="text-[11px] text-muted-foreground mb-1">备注说明</p>
        <p className="text-sm">{agent.profileDescription || '暂无备注说明'}</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        {agent.status === 'working' ? (
          <Button variant="outline" size="sm" disabled={mutationBlocked} onClick={() => onTogglePause(agent)}>
            <Pause className="w-3.5 h-3.5 mr-1.5" /> 暂停
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={mutationBlocked} onClick={() => onTogglePause(agent)}>
            <Play className="w-3.5 h-3.5 mr-1.5" /> 恢复
          </Button>
        )}
        <HighRiskActionButton
          variant="outline"
          size="sm"
          className="text-destructive"
          idleLabel="删除"
          confirmLabel="确认删除"
          busyLabel="删除中…"
          riskLabel="草稿删除"
          riskMeta="会隐藏当前 Agent 卡片"
          riskText="再次点击将隐藏当前面板中的 Agent 卡片，并写入本地草稿；不会立即删除网关内部 Agent。"
          tone="danger"
          disabled={mutationBlocked}
          icon={<Trash2 className="w-3.5 h-3.5" />}
          onConfirm={() => onDelete(agent)}
        />
      </div>
    </TabsContent>
  )
}
