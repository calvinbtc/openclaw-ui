export type AgentStatus = 'working' | 'idle' | 'waiting' | 'error' | 'paused'
export type TriggerType = 'manual' | 'scheduled' | 'event' | 'delegated'
export type AgentHierarchyKind = 'main' | 'subagent'
export type AgentVisualTheme = 'default' | 'emerald' | 'violet' | 'amber' | 'rose' | 'slate'

export interface AgentInfo {
  id: string
  name: string
  role: string
  hierarchyKind: AgentHierarchyKind
  profileDescription: string
  profileEmoji: string
  profileAvatar: string
  profileTheme: AgentVisualTheme
  status: AgentStatus
  model: string
  provider: string
  currentTask: string
  triggerType: TriggerType
  tokensToday: number
  costToday: number
  contextUsage: number
  uptime: string
  memoryStatus: string
  sessionCount: number
  taskSessionKey?: string
  taskSessionLabel?: string
}

export interface GatewaySessionRow {
  key?: string
  displayName?: string
  label?: string
  status?: string
  agentId?: string
  totalTokens?: number
  estimatedCostUsd?: number
  startedAt?: number
  endedAt?: number
  runtimeMs?: number
  updatedAt?: number
}

export interface ApiModelRow {
  id: string
  name?: string
  provider?: string
  contextWindow?: number
}

export interface ParsedConfigSlice {
  agents?: Record<string, unknown> & {
    defaults?: { model?: { primary?: string; fallbacks?: string[] } }
    list?: Array<{ id?: string; agentId?: string; role?: string; name?: string; label?: string }>
  }
}

export type BoundaryPermission = {
  label: string
  value: string
  enabled: boolean
}

export type AgentProfileDraft = {
  name: string
  roleLabel: string
  description: string
  emoji: string
  avatar: string
  theme: AgentVisualTheme
}

export type AgentProfileSaveMode = 'unknown' | 'local_draft' | 'remote_identity'

export type AgentDraftCheck = {
  errors: string[]
  warnings: string[]
  changes: string[]
  summary: string
}

export const DEFAULT_CONTEXT_TOKENS = 200_000

export const DEFAULT_BOUNDARIES: BoundaryPermission[] = [
  { label: '文件系统访问', value: '~/project/**', enabled: true },
  { label: '网络访问', value: '允许出站请求', enabled: true },
  { label: '命令执行', value: 'npm, git, node', enabled: true },
  { label: '系统操作', value: '禁止', enabled: false },
  { label: '敏感文件', value: '禁止 .env, credentials', enabled: false },
]

function summarizeChanges(changes: string[]): string {
  return (changes.length > 0 ? changes : ['未检测到字段变化，将仅保持当前草稿状态']).join('；')
}

export function hierarchyLabel(kind: AgentHierarchyKind): string {
  return kind === 'main' ? '主 Agent' : '子代理'
}

export function normalizeVisualTheme(input: string | undefined): AgentVisualTheme {
  switch (input) {
    case 'emerald':
    case 'violet':
    case 'amber':
    case 'rose':
    case 'slate':
      return input
    default:
      return 'default'
  }
}

export function normalizeShortProfileText(input: string | undefined, max = 2): string {
  if (typeof input !== 'string') return ''
  return input.trim().slice(0, max)
}

export function visualThemeLabel(theme: AgentVisualTheme): string {
  switch (theme) {
    case 'emerald':
      return '青绿'
    case 'violet':
      return '紫色'
    case 'amber':
      return '琥珀'
    case 'rose':
      return '玫红'
    case 'slate':
      return '石墨'
    default:
      return '默认'
  }
}

export function inspectAgentProfileDraft(
  agent: AgentInfo,
  savedProfile: AgentProfileDraft | undefined,
  draft: AgentProfileDraft,
): AgentDraftCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const changes: string[] = []
  const baseline: AgentProfileDraft = savedProfile ?? {
    name: agent.name,
    roleLabel: agent.role,
    description: agent.profileDescription,
    emoji: agent.profileEmoji,
    avatar: agent.profileAvatar,
    theme: agent.profileTheme,
  }

  if (!draft.name.trim()) errors.push('显示名称不能为空')
  if (draft.emoji && draft.avatar) warnings.push('当前同时填写了 Emoji 与 Avatar，卡片将优先显示 Emoji')
  if (
    draft.roleLabel.trim() ||
    draft.description.trim() ||
    draft.emoji.trim() ||
    draft.avatar.trim() ||
    draft.theme !== 'default'
  ) {
    warnings.push('除名称外，其余基础资料当前仍保存为本地草稿')
  }

  if (baseline.name !== draft.name) changes.push(`显示名称改为“${draft.name || agent.id}”`)
  if (baseline.roleLabel !== draft.roleLabel) changes.push(`角色标签改为“${draft.roleLabel || '空值'}”`)
  if (baseline.description !== draft.description) changes.push(draft.description ? '更新备注说明' : '清空备注说明')
  if (baseline.emoji !== draft.emoji) changes.push(draft.emoji ? `设置 Emoji 为 ${draft.emoji}` : '清空 Emoji 标识')
  if (baseline.avatar !== draft.avatar) changes.push(draft.avatar ? `设置 Avatar 简写为 ${draft.avatar}` : '清空 Avatar 简写')
  if (baseline.theme !== draft.theme) changes.push(`主题色改为 ${visualThemeLabel(draft.theme)}`)

  return {
    errors,
    warnings,
    changes,
    summary: summarizeChanges(changes),
  }
}

export function inspectPromptDraft(initialPrompt: string, nextPrompt: string): AgentDraftCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const changes: string[] = []
  const normalizedInitial = initialPrompt.trim()
  const normalizedNext = nextPrompt.trim()

  if (!normalizedNext) warnings.push('当前将保存为空白角色设定草稿')
  if (normalizedInitial !== normalizedNext) {
    changes.push(normalizedNext ? `更新角色设定草稿（约 ${normalizedNext.length} 字）` : '清空角色设定草稿')
  }

  return {
    errors,
    warnings,
    changes,
    summary: summarizeChanges(changes),
  }
}

export function inspectBoundaryDraft(initialBoundaries: BoundaryPermission[], nextBoundaries: BoundaryPermission[]): AgentDraftCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const changes: string[] = []

  const changedLabels = nextBoundaries
    .filter((item, index) => {
      const prev = initialBoundaries[index]
      return !prev || prev.label !== item.label || prev.enabled !== item.enabled || prev.value !== item.value
    })
    .map((item) => item.label)

  const enabledCount = nextBoundaries.filter((item) => item.enabled).length
  if (enabledCount === 0) warnings.push('当前已关闭全部权限边界开关，仅作为本地治理草稿参考')
  if (changedLabels.length > 0) {
    changes.push(`更新权限边界：${changedLabels.join('、')}`)
  }

  return {
    errors,
    warnings,
    changes,
    summary: summarizeChanges(changes),
  }
}

function parseSessionKeyAgentId(key: string | undefined): string | undefined {
  if (!key) return undefined
  const parts = key.split(':')
  if (parts[0] !== 'agent' || parts.length < 3) return undefined
  return parts[1]
}

function parseSessionKeyChannelGroup(key: string | undefined): string | undefined {
  if (!key) return undefined
  const parts = key.split(':')
  if (parts[0] !== 'agent' || parts.length < 3) return undefined
  const rest = parts.slice(2)
  if (rest.length === 1 && rest[0] === 'main') return 'heartbeat'
  if (rest[0] === 'cron') return 'cron'
  return rest.join(':') || undefined
}

export function resolveSessionAgentId(s: GatewaySessionRow): string | undefined {
  const raw = s.agentId
  if (raw != null && String(raw).trim() !== '') return String(raw)
  return parseSessionKeyAgentId(s.key)
}

export function extractSessions(payload: unknown): GatewaySessionRow[] {
  if (!payload || typeof payload !== 'object') return []
  const p = payload as Record<string, unknown>
  const inner =
    p.ok === true && p.data != null && typeof p.data === 'object'
      ? (p.data as Record<string, unknown>)
      : (p as Record<string, unknown>)

  if (Array.isArray(inner)) return inner as GatewaySessionRow[]

  const sess = inner.sessions
  if (Array.isArray(sess)) return sess as GatewaySessionRow[]
  if (sess && typeof sess === 'object' && !Array.isArray(sess)) {
    const o = sess as Record<string, unknown>
    if (Array.isArray(o.recent)) return o.recent as GatewaySessionRow[]
    return Object.values(sess).filter(
      (x): x is GatewaySessionRow =>
        x != null && typeof x === 'object' && ('key' in x || 'sessionId' in x || 'agentId' in x),
    )
  }

  if (Array.isArray(inner.recent)) return inner.recent as GatewaySessionRow[]

  return []
}

export function splitPrimaryModel(primary: string): { provider: string; model: string } {
  const p = (primary ?? '').trim()
  const i = p.indexOf('/')
  if (i > 0) {
    return { provider: p.slice(0, i), model: p.slice(i + 1) || p }
  }
  return { provider: '—', model: p || '—' }
}

function roleFromConfig(parsed: ParsedConfigSlice | null, agentId: string, isDefault: boolean): string {
  if (isDefault) return '默认代理'
  const agents = parsed?.agents
  if (!agents || typeof agents !== 'object') return `代理 · ${agentId}`

  const direct = (agents as Record<string, unknown>)[agentId]
  if (direct && typeof direct === 'object') {
    const o = direct as { role?: string; name?: string; label?: string }
    const r = o.role ?? o.name ?? o.label
    if (typeof r === 'string' && r.trim()) return r
  }

  const list = agents.list
  if (Array.isArray(list)) {
    const found = list.find((x) => x?.id === agentId || x?.agentId === agentId)
    if (found) {
      const r = found.role ?? found.name ?? found.label
      if (typeof r === 'string' && r.trim()) return r
    }
  }

  return `代理 · ${agentId}`
}

function displayNameFromConfig(parsed: ParsedConfigSlice | null, agentId: string, fallback: string): string {
  const agents = parsed?.agents
  if (!agents || typeof agents !== 'object') return fallback

  const direct = (agents as Record<string, unknown>)[agentId]
  if (direct && typeof direct === 'object') {
    const o = direct as { name?: string; label?: string; displayName?: string }
    const found = o.displayName ?? o.name ?? o.label
    if (typeof found === 'string' && found.trim()) return found
  }

  const list = agents.list
  if (Array.isArray(list)) {
    const found = list.find((x) => x?.id === agentId || x?.agentId === agentId)
    const name = found?.name ?? found?.label
    if (typeof name === 'string' && name.trim()) return name
  }

  return fallback
}

export function applyProfileDraft(agent: AgentInfo, profile?: AgentProfileDraft): AgentInfo {
  if (!profile) return agent
  const nextName = typeof profile.name === 'string' ? profile.name.trim() : ''
  const nextRoleLabel = typeof profile.roleLabel === 'string' ? profile.roleLabel.trim() : ''
  const nextDescription = typeof profile.description === 'string' ? profile.description.trim() : ''
  const nextEmoji = normalizeShortProfileText(profile.emoji)
  const nextAvatar = normalizeShortProfileText(profile.avatar)
  const nextTheme = normalizeVisualTheme(profile.theme)
  return {
    ...agent,
    name: nextName || agent.name,
    role: nextRoleLabel || agent.role,
    profileDescription: nextDescription,
    profileEmoji: nextEmoji,
    profileAvatar: nextAvatar,
    profileTheme: nextTheme,
  }
}

function formatDurationMs(ms: number | undefined): string {
  if (ms == null || Number.isNaN(ms) || ms <= 0) return '—'
  const sec = Math.max(0, ms / 1000)
  if (sec < 60) return sec < 10 ? `${sec.toFixed(1)} 秒` : `${Math.round(sec)} 秒`
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`
}

function sessionStartedMs(s: GatewaySessionRow): number {
  const u = s.startedAt ?? s.updatedAt
  if (u == null) return 0
  return typeof u === 'number' ? u : 0
}

function isRunningStatus(status: string | undefined): boolean {
  const x = (status ?? '').toLowerCase()
  return x === 'running' || x === 'working' || x === 'active'
}

export function preferredTaskSession(list: GatewaySessionRow[], agentId: string): GatewaySessionRow | undefined {
  const exactMain = list.find((x) => x.key === `agent:${agentId}:main`)
  if (exactMain) return exactMain
  const directMain = list.find((x) => {
    const key = x.key ?? ''
    return key.startsWith(`agent:${agentId}:`) && key.endsWith(':main')
  })
  if (directMain) return directMain
  return list.reduce<GatewaySessionRow | undefined>((best, cur) => {
    if (!cur.key) return best
    if (!best) return cur
    return sessionStartedMs(cur) >= sessionStartedMs(best) ? cur : best
  }, undefined)
}

export function sessionDisplayLabel(session: GatewaySessionRow): string {
  return String(session.displayName ?? session.label ?? session.key ?? '未命名会话')
}

export function sessionUpdatedMs(session: GatewaySessionRow): number {
  return typeof session.updatedAt === 'number' ? session.updatedAt : sessionStartedMs(session)
}

export function groupModelsByProvider(models: ApiModelRow[]): { provider: string; models: ApiModelRow[] }[] {
  const map = new Map<string, ApiModelRow[]>()
  for (const m of models) {
    const p = (m.provider ?? 'unknown').trim() || 'unknown'
    if (!map.has(p)) map.set(p, [])
    map.get(p)!.push(m)
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, list]) => ({
      provider,
      models: list.sort((x, y) => (x.name ?? x.id).localeCompare(y.name ?? y.id)),
    }))
}

export function dedupeAgentsById(rows: AgentInfo[]): AgentInfo[] {
  const seen = new Set<string>()
  const out: AgentInfo[] = []
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue
    seen.add(row.id)
    out.push(row)
  }
  return out
}

export function extractIdentityPrompt(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const root = payload as Record<string, unknown>
  const data = (root.data ?? root) as Record<string, unknown>
  const candidates = [
    data.systemPrompt,
    data.prompt,
    (data.identity as Record<string, unknown> | undefined)?.systemPrompt,
    (data.identity as Record<string, unknown> | undefined)?.prompt,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c
  }
  return null
}

export function buildAgentInfos(
  gatewayAgents: Record<string, unknown>[],
  sessions: GatewaySessionRow[],
  parsed: ParsedConfigSlice | null,
): AgentInfo[] {
  const primary = parsed?.agents?.defaults?.model?.primary ?? ''
  const { provider: defaultProvider, model: defaultModel } = splitPrimaryModel(primary)

  const byAgent = new Map<string, GatewaySessionRow[]>()
  for (const s of sessions) {
    const aid = resolveSessionAgentId(s)
    if (!aid) continue
    if (!byAgent.has(aid)) byAgent.set(aid, [])
    byAgent.get(aid)!.push(s)
  }

  return gatewayAgents.map((g) => {
    const agentId = String((g as { agentId?: string }).agentId ?? 'unknown')
    const isDefault = Boolean((g as { isDefault?: boolean }).isDefault)
    const gatewayDisplayName = (g as { displayName?: string; name?: string; label?: string }).displayName
      ?? (g as { displayName?: string; name?: string; label?: string }).name
      ?? (g as { displayName?: string; name?: string; label?: string }).label
    const heartbeat = ((g as { heartbeat?: Record<string, unknown> }).heartbeat ?? {}) as {
      enabled?: boolean
      every?: string
      prompt?: string
    }
    const gwSessions = ((g as { sessions?: Record<string, unknown> }).sessions ?? {}) as {
      count?: number
      path?: string
    }

    const list = byAgent.get(agentId) ?? []
    const tokensToday = list.reduce((sum, x) => sum + (typeof x.totalTokens === 'number' ? x.totalTokens : 0), 0)
    const costToday = list.reduce(
      (sum, x) => sum + (typeof x.estimatedCostUsd === 'number' ? x.estimatedCostUsd : 0),
      0,
    )

    const hasRunning = list.some((x) => isRunningStatus(x.status))
    const status: AgentStatus = hasRunning || heartbeat.enabled ? 'working' : 'idle'

    const running = list.filter((x) => isRunningStatus(x.status))
    const latestActive = running.reduce<GatewaySessionRow | null>((best, cur) => {
      if (!best) return cur
      return sessionStartedMs(cur) >= sessionStartedMs(best) ? cur : best
    }, null)

    const hbEvery = heartbeat.every ?? ''
    const promptPreview = heartbeat.prompt ? String(heartbeat.prompt).slice(0, 120) : ''
    const heartbeatTask =
      heartbeat.enabled
        ? `心跳 ${hbEvery || '已启用'}${promptPreview ? ` · ${promptPreview}` : ''}`
        : ''

    const sessionTask =
      latestActive != null
        ? String(latestActive.displayName ?? latestActive.label ?? latestActive.key ?? '进行中会话')
        : ''

    const preferredSession = preferredTaskSession(list, agentId)
    const taskSessionKey = preferredSession?.key
    const taskSessionLabel =
      taskSessionKey != null
        ? String(preferredSession?.displayName ?? preferredSession?.label ?? taskSessionKey)
        : undefined

    const currentTask = sessionTask || heartbeatTask || (list.length > 0 ? `${list.length} 条会话` : '暂无任务')

    const hasCronForAgent = list.some((x) => parseSessionKeyChannelGroup(x.key) === 'cron')
    let triggerType: TriggerType = 'manual'
    if (heartbeat.enabled || hasCronForAgent) triggerType = 'scheduled'

    const contextUsage = Math.min(100, Math.round((tokensToday / DEFAULT_CONTEXT_TOKENS) * 100))
    const totalRuntime = list.reduce((sum, x) => sum + (typeof x.runtimeMs === 'number' ? x.runtimeMs : 0), 0)
    const uptime = totalRuntime > 0 ? formatDurationMs(totalRuntime) : '—'

    const gwCount = typeof gwSessions.count === 'number' ? gwSessions.count : 0
    const sessionCount = Math.max(list.length, gwCount)
    const hierarchyKind: AgentHierarchyKind = isDefault || agentId === 'main' ? 'main' : 'subagent'

    return {
      id: agentId,
      name: displayNameFromConfig(parsed, agentId, typeof gatewayDisplayName === 'string' && gatewayDisplayName.trim() ? gatewayDisplayName : agentId),
      role: roleFromConfig(parsed, agentId, isDefault),
      hierarchyKind,
      profileDescription: '',
      profileEmoji: '',
      profileAvatar: '',
      profileTheme: 'default',
      status,
      model: defaultModel,
      provider: defaultProvider,
      currentTask,
      triggerType,
      tokensToday,
      costToday,
      contextUsage,
      uptime,
      memoryStatus: list.length > 0 ? '正常' : '—',
      sessionCount,
      taskSessionKey,
      taskSessionLabel,
    }
  })
}
