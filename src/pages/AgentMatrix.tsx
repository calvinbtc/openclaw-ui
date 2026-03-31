import { useState, useEffect, useMemo, useCallback } from 'react'
import { Bot, Plus, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { DraftWorkspaceBanner } from '@/components/DraftWorkspaceBanner'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { AgentCard } from '@/components/agent-matrix/AgentCard'
import { AgentDetailPanel } from '@/components/agent-matrix/AgentDetailPanel'
import {
  applyProfileDraft,
  buildAgentInfos,
  DEFAULT_BOUNDARIES,
  dedupeAgentsById,
  extractSessions,
  groupModelsByProvider,
  normalizeShortProfileText,
  normalizeVisualTheme,
  splitPrimaryModel,
  type AgentInfo,
  type AgentProfileDraft,
  type AgentProfileSaveMode,
  type AgentStatus,
  type ApiModelRow,
  type BoundaryPermission,
  type GatewaySessionRow,
  type ParsedConfigSlice,
} from '@/lib/agent-matrix'
import { statusConfig } from '@/lib/agent-matrix-ui'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { exportDraftWithFeedback, importDraftWithFeedback, resetDraftWithFeedback } from '@/lib/draft-workspace'
import { toast } from '@/lib/toast'
import { useGatewayStore } from '@/stores/gateway'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { useLocalDraftPersistence } from '@/hooks/useLocalDraftPersistence'
const AGENTS_DRAFT_KEY = 'openclaw-ui-agent-matrix-draft'
type SaveResult = {
  ok: boolean
  error?: string
  savedMode?: 'remote_file' | 'local_draft'
  savedText?: string
  fileName?: string
}

export default function AgentMatrix() {
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const refresh = useGatewayStore((s) => s.refresh)
  const gatewayAgents = useGatewayStore((s) => s.agents)
  const mutationsBlocked = readOnly || !allowMutations
  const mutationBlockedText = readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作'

  const [initialLoading, setInitialLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [sessions, setSessions] = useState<GatewaySessionRow[]>([])
  const [apiModels, setApiModels] = useState<ApiModelRow[]>([])
  const [parsedConfig, setParsedConfig] = useState<ParsedConfigSlice | null>(null)

  const [selectedAgent, setSelectedAgent] = useState<AgentInfo | null>(null)
  const [menuOpenAgentId, setMenuOpenAgentId] = useState<string | null>(null)
  const [filter, setFilter] = useState<AgentStatus | 'all'>('all')
  const [statusOverrides, setStatusOverrides] = useState<Record<string, AgentStatus>>({})
  const [savedProfiles, setSavedProfiles] = useState<Record<string, AgentProfileDraft>>({})
  const [profileSaveModes, setProfileSaveModes] = useState<Record<string, AgentProfileSaveMode>>({})
  const [savedPrompts, setSavedPrompts] = useState<Record<string, string>>({})
  const [savedBoundaries, setSavedBoundaries] = useState<Record<string, BoundaryPermission[]>>({})
  const [hiddenAgentIds, setHiddenAgentIds] = useState<string[]>([])
  const [customAgents, setCustomAgents] = useState<AgentInfo[]>([])
  const [lastDraftChangeSummary, setLastDraftChangeSummary] = useState<string | null>(null)
  const [mainSessionModelOverride, setMainSessionModelOverride] = useState<{
    provider: string
    model: string
  } | null>(null)

  const handleMainSessionModelApplied = useCallback((fullModel: string) => {
    const { provider, model } = splitPrimaryModel(fullModel)
    setMainSessionModelOverride({ provider, model })
    setSelectedAgent((a) => (a && a.id === 'main' ? { ...a, provider, model } : a))
  }, [])

  const loadInitial = useCallback(async () => {
    setInitialLoading(true)
    setFetchError(null)
    try {
      const [sRes, mRes, cRes] = await Promise.all([
        api.sessions(),
        api.models(),
        api.config(),
        refresh().then(() => null),
      ])
      const s = sRes as { ok?: boolean; error?: string }
      const m = mRes as { ok?: boolean; error?: string; data?: { models?: ApiModelRow[] } }
      const c = cRes as { ok?: boolean; error?: string }
      if (s.ok === false) throw new Error(s.error || '加载会话失败')
      if (m.ok === false) throw new Error(m.error || '加载模型失败')
      if (c.ok === false) throw new Error(c.error || '加载配置失败')

      setSessions(extractSessions(sRes))
      setApiModels(Array.isArray(m.data?.models) ? m.data!.models! : [])
      const parsed = (cRes as { data?: { parsed?: ParsedConfigSlice } }).data?.parsed ?? null
      setParsedConfig(parsed)
    } catch (e) {
      setFetchError(e instanceof Error ? e.message : '加载失败')
      setSessions([])
      setApiModels([])
      setParsedConfig(null)
    } finally {
      setInitialLoading(false)
    }
  }, [refresh])

  useEffect(() => {
    void loadInitial()
  }, [loadInitial])

  const modelsGrouped = useMemo(() => groupModelsByProvider(apiModels), [apiModels])

  const agents = useMemo(() => {
    const rawBase =
      Array.isArray(gatewayAgents) && gatewayAgents.length > 0
        ? buildAgentInfos(gatewayAgents as Record<string, unknown>[], sessions, parsedConfig)
        : []
    const base = dedupeAgentsById(rawBase)
    const mergedBase = base.map((a) => {
      const next = mainSessionModelOverride && a.id === 'main'
        ? { ...a, provider: mainSessionModelOverride.provider, model: mainSessionModelOverride.model }
        : a
      const withStatus = statusOverrides[next.id] ? { ...next, status: statusOverrides[next.id] } : next
      const profile = savedProfiles[withStatus.id]
      return applyProfileDraft(withStatus, profile)
    })
    const baseIds = new Set(mergedBase.map((a) => a.id))
    const mergedCustom = dedupeAgentsById(customAgents)
      .filter((a) => !baseIds.has(a.id))
      .map((a) => {
      const withStatus = statusOverrides[a.id] ? { ...a, status: statusOverrides[a.id] } : a
      const profile = savedProfiles[withStatus.id]
      return applyProfileDraft(withStatus, profile)
      })
    return dedupeAgentsById([...mergedBase, ...mergedCustom]).filter((a) => !hiddenAgentIds.includes(a.id))
  }, [gatewayAgents, sessions, parsedConfig, mainSessionModelOverride, statusOverrides, hiddenAgentIds, customAgents, savedProfiles])

  const filtered = (filter === 'all' ? agents : agents.filter((a) => a.status === filter)).slice().sort((a, b) => {
    if (a.hierarchyKind !== b.hierarchyKind) return a.hierarchyKind === 'main' ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })
  const hasLocalDraft =
    Object.keys(statusOverrides).length > 0 ||
    Object.keys(savedProfiles).length > 0 ||
    Object.keys(profileSaveModes).some((key) => profileSaveModes[key] === 'local_draft') ||
    Object.keys(savedPrompts).length > 0 ||
    Object.keys(savedBoundaries).length > 0 ||
    hiddenAgentIds.length > 0 ||
    customAgents.length > 0 ||
    mainSessionModelOverride != null

  const draftPayload = useMemo(() => ({
    statusOverrides,
    savedProfiles,
    profileSaveModes,
    savedPrompts,
    savedBoundaries,
    hiddenAgentIds,
    customAgents,
    mainSessionModelOverride,
  }), [
    customAgents,
    hiddenAgentIds,
    mainSessionModelOverride,
    profileSaveModes,
    savedBoundaries,
    savedProfiles,
    savedPrompts,
    statusOverrides,
  ])

  const handleHydrateDraft = useCallback((stored: {
      statusOverrides?: Record<string, AgentStatus>
      savedProfiles?: Record<string, AgentProfileDraft>
      profileSaveModes?: Record<string, AgentProfileSaveMode>
      savedPrompts?: Record<string, string>
      savedBoundaries?: Record<string, BoundaryPermission[]>
      hiddenAgentIds?: string[]
      customAgents?: AgentInfo[]
      mainSessionModelOverride?: { provider: string; model: string } | null
  }) => {
      setStatusOverrides(stored.statusOverrides ?? {})
      setSavedProfiles(stored.savedProfiles ?? {})
      setProfileSaveModes(stored.profileSaveModes ?? {})
      setSavedPrompts(stored.savedPrompts ?? {})
      setSavedBoundaries(stored.savedBoundaries ?? {})
      setHiddenAgentIds(stored.hiddenAgentIds ?? [])
      setCustomAgents(dedupeAgentsById(stored.customAgents ?? []))
      setMainSessionModelOverride(stored.mainSessionModelOverride ?? null)
  }, [])

  const { draftHydrated } = useLocalDraftPersistence({
    storageKey: AGENTS_DRAFT_KEY,
    value: draftPayload,
    hasDraft: hasLocalDraft,
    onHydrate: handleHydrateDraft,
  })

  useEffect(() => {
    if (!selectedAgent) return
    const latest = agents.find((agent) => agent.id === selectedAgent.id)
    if (!latest) {
      setSelectedAgent(null)
      return
    }
    if (
      latest.status !== selectedAgent.status ||
      latest.name !== selectedAgent.name ||
      latest.role !== selectedAgent.role ||
      latest.profileDescription !== selectedAgent.profileDescription ||
      latest.profileEmoji !== selectedAgent.profileEmoji ||
      latest.profileAvatar !== selectedAgent.profileAvatar ||
      latest.profileTheme !== selectedAgent.profileTheme ||
      latest.model !== selectedAgent.model ||
      latest.provider !== selectedAgent.provider ||
      latest.currentTask !== selectedAgent.currentTask ||
      latest.tokensToday !== selectedAgent.tokensToday ||
      latest.sessionCount !== selectedAgent.sessionCount
    ) {
      setSelectedAgent((prev) => (prev ? { ...prev, ...latest } : prev))
    }
  }, [agents, selectedAgent])

  const handleTogglePause = useCallback((agent: AgentInfo) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const nextStatus: AgentStatus = agent.status === 'paused' ? 'idle' : 'paused'
    setStatusOverrides((prev) => ({ ...prev, [agent.id]: nextStatus }))
    setSelectedAgent((prev) => prev && prev.id === agent.id ? { ...prev, status: nextStatus } : prev)
    setLastDraftChangeSummary(nextStatus === 'paused' ? `暂停 Agent 草稿：${agent.name}` : `恢复 Agent 草稿：${agent.name}`)
    toast(nextStatus === 'paused' ? `已暂停 ${agent.name}` : `已恢复 ${agent.name}`, 'success')
  }, [mutationBlockedText, mutationsBlocked])

  const handleDeleteAgent = useCallback((agent: AgentInfo) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setHiddenAgentIds((prev) => [...new Set([...prev, agent.id])])
    setCustomAgents((prev) => prev.filter((item) => item.id !== agent.id))
    setSelectedAgent(null)
    setLastDraftChangeSummary(`移除 Agent 卡片草稿：${agent.name}`)
    toast(`已移除 ${agent.name}`, 'success')
  }, [mutationBlockedText, mutationsBlocked])

  const handleSavePrompt = useCallback(
    async (agentId: string, prompt: string, summary: string, fileName: string): Promise<SaveResult> => {
      if (mutationsBlocked) {
        toast(mutationBlockedText, 'error')
        return { ok: false, error: mutationBlockedText }
      }
      const safeName = fileName?.trim() || 'IDENTITY.md'
      try {
        await api.agentFileSet(agentId, safeName, { content: prompt })
        setSavedPrompts((prev) => {
          if (!(agentId in prev)) return prev
          const next = { ...prev }
          delete next[agentId]
          return next
        })
        setLastDraftChangeSummary(summary)
        const savedText = `人设文件已写入远端 ${safeName}：${summary}`
        toast(savedText, 'success')
        return { ok: true, savedMode: 'remote_file', savedText, fileName: safeName }
      } catch (e) {
        const msg = e instanceof Error ? e.message : '写入远端文件失败'
    setSavedPrompts((prev) => ({ ...prev, [agentId]: prompt }))
        setLastDraftChangeSummary(summary)
        const savedText = `远端写入失败，已回退保存为本地草稿（${safeName}）：${summary}`
        toast(`${savedText}；原因：${msg}`, 'info')
        return { ok: true, savedMode: 'local_draft', savedText, fileName: safeName }
      }
    },
    [mutationBlockedText, mutationsBlocked],
  )

  const handleCopyPromptToLocalDraft = useCallback(
    (agentId: string, text: string) => {
      if (mutationsBlocked) {
        toast(mutationBlockedText, 'error')
        return
      }
      setSavedPrompts((prev) => ({ ...prev, [agentId]: text }))
      setLastDraftChangeSummary('已将当前人设编辑区同步到面板本地草稿')
      toast('已写入本地人设草稿', 'success')
    },
    [mutationBlockedText, mutationsBlocked],
  )

  const handleSaveProfile = useCallback(async (agentId: string, profile: AgentProfileDraft, summary: string): Promise<SaveResult> => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return { ok: false, error: mutationBlockedText }
    }
    const normalized = profile.name.trim() || agentId
    const normalizedRoleLabel = profile.roleLabel.trim()
    const normalizedDescription = profile.description.trim()
    const normalizedEmoji = normalizeShortProfileText(profile.emoji)
    const normalizedAvatar = normalizeShortProfileText(profile.avatar)
    const normalizedTheme = normalizeVisualTheme(profile.theme)
    const localDraft: AgentProfileDraft = {
      name: normalized,
      roleLabel: normalizedRoleLabel,
      description: normalizedDescription,
      emoji: normalizedEmoji,
      avatar: normalizedAvatar,
      theme: normalizedTheme,
    }
    const saveLocalOnly = (message: string) => {
      setSavedProfiles((prev) => ({ ...prev, [agentId]: localDraft }))
      setProfileSaveModes((prev) => ({ ...prev, [agentId]: 'local_draft' }))
      setLastDraftChangeSummary(summary)
      setSelectedAgent((prev) => (prev && prev.id === agentId
        ? {
          ...prev,
          name: normalized,
          role: normalizedRoleLabel || prev.role,
          profileDescription: normalizedDescription,
          profileEmoji: normalizedEmoji,
          profileAvatar: normalizedAvatar,
          profileTheme: normalizedTheme,
        }
        : prev))
      toast(`${message}：${summary}`, 'info')
    }

    if (customAgents.some((item) => item.id === agentId)) {
      saveLocalOnly('自定义 Agent 名称已保存为本地草稿')
      return { ok: true }
    }

    try {
      const res = (await api.agentIdentityNameUpdate(agentId, { name: normalized })) as {
        ok?: boolean
        error?: string
        data?: { source?: string }
      }
      if (res.ok === false) throw new Error(res.error || '保存失败')
      setSavedProfiles((prev) => {
        const shouldKeepLocal =
          !!normalizedRoleLabel ||
          !!normalizedDescription ||
          !!normalizedEmoji ||
          !!normalizedAvatar ||
          normalizedTheme !== 'default'
        if (shouldKeepLocal) return { ...prev, [agentId]: localDraft }
        if (!(agentId in prev)) return prev
        const next = { ...prev }
        delete next[agentId]
        return next
      })
      setProfileSaveModes((prev) => ({
        ...prev,
        [agentId]:
          res.data?.source === 'gateway-identity-file'
            ? (
              normalizedRoleLabel ||
              normalizedDescription ||
              normalizedEmoji ||
              normalizedAvatar ||
              normalizedTheme !== 'default'
                ? 'local_draft'
                : 'remote_identity'
            )
            : 'unknown',
      }))
      setLastDraftChangeSummary(summary)
      setSelectedAgent((prev) => (prev && prev.id === agentId
        ? {
          ...prev,
          name: normalized,
          role: normalizedRoleLabel || prev.role,
          profileDescription: normalizedDescription,
          profileEmoji: normalizedEmoji,
          profileAvatar: normalizedAvatar,
          profileTheme: normalizedTheme,
        }
        : prev))
      toast(
        normalizedRoleLabel || normalizedDescription || normalizedEmoji || normalizedAvatar || normalizedTheme !== 'default'
          ? `名称已写入网关，其余基础信息与视觉样式已保存为本地草稿：${summary}`
          : `Agent 名称已写入网关 IDENTITY.md：${summary}`,
        'success',
      )
      await loadInitial()
      return { ok: true }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '保存失败'
      if (
        msg.includes('not found') ||
        msg.includes('unknown method') ||
        msg.includes('missing scope') ||
        msg.includes('invalid agents.files') ||
        msg.includes('IDENTITY.md')
      ) {
        saveLocalOnly('当前网关暂不支持该 Agent 远端改名，已回退保存到本地草稿')
        return { ok: true }
      }
      toast(msg, 'error')
      return { ok: false, error: msg }
    }
  }, [customAgents, loadInitial, mutationBlockedText, mutationsBlocked])

  const handleSaveBoundaries = useCallback(async (agentId: string, boundaries: BoundaryPermission[], summary: string): Promise<SaveResult> => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return { ok: false, error: mutationBlockedText }
    }
    setSavedBoundaries((prev) => ({ ...prev, [agentId]: boundaries.map((item) => ({ ...item })) }))
    setLastDraftChangeSummary(summary)
    toast(`权限边界已保存：${summary}`, 'success')
    return { ok: true }
  }, [mutationBlockedText, mutationsBlocked])

  const handleAddAgent = () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const name = window.prompt('请输入新代理 ID', `agent-${customAgents.length + 1}`)
    if (!name || !name.trim()) return
    const id = name.trim()
    const exists = agents.some((agent) => agent.id === id)
    if (exists) {
      toast('该代理已存在', 'error')
      return
    }
    const newAgent: AgentInfo = {
      id,
      name: id,
      role: '自定义代理',
      hierarchyKind: 'subagent',
      profileDescription: '',
      profileEmoji: '',
      profileAvatar: '',
      profileTheme: 'default',
      status: 'idle',
      model: mainSessionModelOverride?.model ?? '—',
      provider: mainSessionModelOverride?.provider ?? '—',
      currentTask: '等待分配任务',
      triggerType: 'manual',
      tokensToday: 0,
      costToday: 0,
      contextUsage: 0,
      uptime: '—',
      memoryStatus: '—',
      sessionCount: 0,
      taskSessionKey: undefined,
      taskSessionLabel: undefined,
    }
    setCustomAgents((prev) => [...prev, newAgent])
    setHiddenAgentIds((prev) => prev.filter((item) => item !== id))
    setLastDraftChangeSummary(`新增自定义 Agent 草稿：${id}`)
    toast(`已新增代理 ${id}`, 'success')
  }

  const handleExportDraft = () => {
    exportDraftWithFeedback('openclaw-agent-matrix-draft', {
      exportedAt: new Date().toISOString(),
      statusOverrides,
      savedProfiles,
      profileSaveModes,
      savedPrompts,
      savedBoundaries,
      hiddenAgentIds,
      customAgents,
      mainSessionModelOverride,
    }, '代理矩阵草稿已导出')
  }

  const handleImportDraft = async () => {
    await importDraftWithFeedback<{
        statusOverrides?: Record<string, AgentStatus>
        savedProfiles?: Record<string, AgentProfileDraft>
        profileSaveModes?: Record<string, AgentProfileSaveMode>
        savedPrompts?: Record<string, string>
        savedBoundaries?: Record<string, BoundaryPermission[]>
        hiddenAgentIds?: string[]
        customAgents?: AgentInfo[]
        mainSessionModelOverride?: { provider: string; model: string } | null
    }>({
      blocked: mutationsBlocked,
      blockedMessage: mutationBlockedText,
      apply: (payload) => {
      setStatusOverrides(payload.statusOverrides ?? {})
      setSavedProfiles(payload.savedProfiles ?? {})
      setProfileSaveModes(payload.profileSaveModes ?? {})
      setSavedPrompts(payload.savedPrompts ?? {})
      setSavedBoundaries(payload.savedBoundaries ?? {})
      setHiddenAgentIds(payload.hiddenAgentIds ?? [])
      setCustomAgents(payload.customAgents ?? [])
      setMainSessionModelOverride(payload.mainSessionModelOverride ?? null)
      },
      onImported: () => {
        setLastDraftChangeSummary('已导入代理矩阵草稿')
      },
      successMessage: '代理矩阵草稿已导入',
    })
  }

  const handleResetDraft = () => {
    resetDraftWithFeedback({
      blocked: mutationsBlocked,
      blockedMessage: mutationBlockedText,
      storageKey: AGENTS_DRAFT_KEY,
      reset: () => {
    setStatusOverrides({})
    setSavedProfiles({})
    setProfileSaveModes({})
    setSavedPrompts({})
    setSavedBoundaries({})
    setHiddenAgentIds([])
    setCustomAgents([])
    setMainSessionModelOverride(null)
      },
      onReset: () => {
        setLastDraftChangeSummary(null)
      },
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">Agent 矩阵</h1>
          <p className="text-sm text-muted-foreground mt-1">管理和监控所有 AI 代理的实时状态</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <Button variant="outline" size="sm" disabled={initialLoading} onClick={() => void loadInitial()}>
            <RefreshCw className={cn('w-4 h-4 mr-2', initialLoading && 'animate-spin')} />
            刷新
          </Button>
          <Button size="sm" disabled={initialLoading || mutationsBlocked} onClick={handleAddAgent}>
            <Plus className="w-4 h-4 mr-2" /> 新增代理
          </Button>
        </div>
      </div>

      <PanelAuditStrip
        scope="persona"
        label="来自面板后端：人设文件经 /api 读取或写入时的结果摘要；本地草稿保存不会经过此通道。"
      />

      <DraftWorkspaceBanner
        title="Agent 矩阵状态"
        badges={[
          { label: '远端读取 + 运行态', tone: 'mixed' },
          { label: '资料草稿本地保存', tone: 'draft' },
          { label: '名称远端优先', tone: 'runtime' },
        ]}
        description={
          <>
              角色设定、权限边界、暂停状态和自定义代理目前仅保存在面板本地，不会直接修改网关内部配置。
            名称调整也会先尝试写远端，再按能力回退或补充本地草稿。
              {hasLocalDraft ? ' 当前存在未同步到网关的本地变更。' : ' 当前显示的是网关实时数据。'}
          </>
        }
        hasLocalDraft={hasLocalDraft}
        currentLimit={mutationsBlocked ? mutationBlockedText : null}
        lastChange={lastDraftChangeSummary}
        importDisabled={mutationsBlocked}
        onImport={() => void handleImportDraft()}
        onExport={handleExportDraft}
        onReset={handleResetDraft}
        resetRiskMeta="本地覆盖会被清空"
        resetRiskText="再次点击将丢弃代理矩阵本地草稿，包括暂停状态覆盖、自定义 Agent、资料草稿与模型覆盖。"
      />

      {fetchError && (
        <div
          className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100"
          role="alert"
        >
          <span>部分数据加载异常：{fetchError}</span>
        </div>
      )}

      {initialLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          正在从网关加载会话、模型与配置…
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        {(['all', 'working', 'idle', 'waiting', 'error', 'paused'] as const).map((s) => (
          <Button
            key={s}
            variant={filter === s ? 'default' : 'outline'}
            size="sm"
            disabled={initialLoading}
            onClick={() => setFilter(s)}
          >
            {s === 'all' ? '全部' : statusConfig[s].label}
            <span className="ml-1.5 text-xs opacity-70">
              {s === 'all' ? agents.length : agents.filter((a) => a.status === s).length}
            </span>
          </Button>
        ))}
      </div>

      {/* Grid */}
      {!initialLoading && agents.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-8 flex flex-col items-center justify-center text-center gap-2">
            <Bot className="w-10 h-10 text-muted-foreground" />
            <p className="font-medium">未检测到代理数据</p>
            <p className="text-sm text-muted-foreground">请确认网关已连接且健康检查返回 Agent 列表。</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {initialLoading
            ? [0, 1, 2, 3].map((i) => (
                <Card key={i} className="overflow-hidden">
                  <CardContent className="p-4 space-y-3 animate-pulse">
                    <div className="flex gap-2">
                      <div className="w-8 h-8 rounded-lg bg-muted" />
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-24 bg-muted rounded" />
                        <div className="h-3 w-32 bg-muted rounded" />
                      </div>
                    </div>
                    <div className="h-3 w-full bg-muted rounded" />
                    <div className="h-1.5 w-full bg-muted rounded" />
                  </CardContent>
                </Card>
              ))
            : filtered.map((agent) => (
                <AgentCard
                  key={agent.id}
                  agent={agent}
                  onSelect={setSelectedAgent}
                  menuOpenAgentId={menuOpenAgentId}
                  setMenuOpenAgentId={setMenuOpenAgentId}
                  onTogglePause={handleTogglePause}
                  mutationBlocked={mutationsBlocked}
                  mutationBlockedText={mutationBlockedText}
                />
              ))}
        </div>
      )}

      {/* Detail panel */}
      {selectedAgent && (
        <>
          <div className="fixed inset-0 bg-black/30 z-40" onClick={() => setSelectedAgent(null)} />
          <AgentDetailPanel
            agent={selectedAgent}
            allAgents={agents}
            sessions={sessions}
            onClose={() => setSelectedAgent(null)}
            modelsGrouped={modelsGrouped}
            onRefresh={loadInitial}
            onMainSessionModelApplied={handleMainSessionModelApplied}
            savedProfile={savedProfiles[selectedAgent.id]}
            profileSaveMode={profileSaveModes[selectedAgent.id] ?? (savedProfiles[selectedAgent.id] ? 'local_draft' : 'unknown')}
            savedPrompt={savedPrompts[selectedAgent.id]}
            savedBoundaries={savedBoundaries[selectedAgent.id] ?? DEFAULT_BOUNDARIES}
            onSaveProfile={handleSaveProfile}
            onSavePrompt={handleSavePrompt}
            onCopyPromptToLocalDraft={handleCopyPromptToLocalDraft}
            onSaveBoundaries={handleSaveBoundaries}
            onTogglePause={handleTogglePause}
            onDelete={handleDeleteAgent}
            mutationBlocked={mutationsBlocked}
            mutationBlockedText={mutationBlockedText}
          />
        </>
      )}
    </div>
  )
}
