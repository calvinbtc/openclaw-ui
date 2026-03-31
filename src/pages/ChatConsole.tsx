import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Copy, Loader2, MessageSquare, RefreshCw, RotateCcw, Search, SendHorizonal, Trash2, X } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import { useGatewayStore } from '@/stores/gateway'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { useNavigate } from 'react-router-dom'

interface SessionRow {
  key: string
  displayName?: string
  label?: string
  status?: string
  modelProvider?: string
  model?: string
  updatedAt?: number | string
}

interface ChatLine {
  id: string
  role: string
  content: string
  time: string
  sortAt: number
}

type MessageFilter = 'all' | 'user' | 'assistant'

function parseSessionAgentId(sessionKey: string): string {
  const parts = sessionKey.split(':')
  if (parts[0] === 'agent' && parts[1]) return parts[1]
  return 'main'
}

function normalizeSessionsPayload(raw: unknown): SessionRow[] {
  if (!raw || typeof raw !== 'object') return []
  const o = raw as Record<string, unknown>
  const data = (o.data ?? o) as Record<string, unknown>
  const sessions = data.sessions
  if (Array.isArray(sessions)) return sessions as SessionRow[]
  if (sessions && typeof sessions === 'object') return Object.values(sessions) as SessionRow[]
  if (Array.isArray(data.recent)) return data.recent as SessionRow[]
  return []
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function normalizeStructuredContent(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeStructuredContent(item))
      .filter(Boolean)
      .join('\n\n')
  }
  if (typeof value !== 'object') return ''

  const block = value as Record<string, unknown>
  const type = typeof block.type === 'string' ? block.type : ''

  if (type === 'text' && typeof block.text === 'string') {
    return block.text
  }

  if (typeof block.thinking === 'string' && block.thinking.trim()) {
    return `[思考]\n${block.thinking}`
  }

  if (type === 'toolCall' || type === 'tool_call') {
    const toolName =
      (typeof block.toolName === 'string' && block.toolName) ||
      (typeof block.name === 'string' && block.name) ||
      'unknown'
    const input = block.input ?? block.arguments ?? block.args
    return input != null
      ? `[工具调用] ${toolName}\n${safeJson(input)}`
      : `[工具调用] ${toolName}`
  }

  if (type === 'toolResult' || type === 'tool_result') {
    const output = normalizeStructuredContent(block.result ?? block.output ?? block.content ?? block.text)
    return output ? `[工具结果]\n${output}` : '[工具结果]'
  }

  if (typeof block.text === 'string' && block.text.trim()) return block.text
  if (typeof block.message === 'string' && block.message.trim()) return block.message

  const nested = normalizeStructuredContent(block.content)
  if (nested) return nested

  return safeJson(block)
}

function messageIdOf(message: Record<string, unknown>, index: number): string {
  const openclaw = message.__openclaw
  if (openclaw && typeof openclaw === 'object' && typeof (openclaw as { id?: unknown }).id === 'string') {
    return (openclaw as { id: string }).id
  }
  const fallback = message.id ?? message.responseId ?? message.timestamp ?? index
  return String(fallback)
}

function normalizeChatHistoryRpc(result: unknown): ChatLine[] {
  if (!result || typeof result !== 'object') return []
  const r = result as { ok?: boolean; data?: unknown }
  if (r.ok === false) return []
  const d = r.data
  const arr = Array.isArray(d)
    ? d
    : d && typeof d === 'object'
      ? (d as { messages?: unknown; history?: unknown; items?: unknown }).messages ??
        (d as { history?: unknown }).history ??
        (d as { items?: unknown }).items ??
        []
      : []
  if (!Array.isArray(arr)) return []

  return arr
    .map((m: unknown, i: number) => {
      const x = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
      const role = String(x.role ?? x.from ?? x.sender ?? x.author ?? 'message')
      const content = normalizeStructuredContent(x.content ?? x.text ?? x.body ?? x.message ?? '')
      const timeRaw = x.ts ?? x.timestamp ?? x.time ?? x.createdAt ?? x.at ?? ''
      const sortAt =
        typeof timeRaw === 'number'
          ? (timeRaw < 1e12 ? timeRaw * 1000 : timeRaw)
          : Number.isNaN(Date.parse(String(timeRaw ?? '')))
            ? 0
            : Date.parse(String(timeRaw))
      const time =
        typeof timeRaw === 'number'
          ? new Date(timeRaw < 1e12 ? timeRaw * 1000 : timeRaw).toLocaleString()
          : timeRaw
            ? String(timeRaw)
            : ''
      return {
        id: messageIdOf(x, i),
        role,
        content,
        time,
        sortAt,
        __index: i,
      }
    })
    .sort((a, b) => {
      if (b.sortAt !== a.sortAt) return b.sortAt - a.sortAt
      return b.__index - a.__index
    })
    .map(({ __index: _index, ...line }) => line)
}

function formatUpdatedAt(value: number | string | undefined): string {
  if (value == null) return '—'
  if (typeof value === 'number') return new Date(value < 1e12 ? value * 1000 : value).toLocaleString()
  const ms = Date.parse(String(value))
  return Number.isNaN(ms) ? String(value) : new Date(ms).toLocaleString()
}

function sessionLabel(s: SessionRow): string {
  return s.displayName ?? s.label ?? s.key
}

function defaultSessionKey(sessions: SessionRow[]): string {
  const main = sessions.find((s) => s.key === 'agent:main:main')
  if (main) return main.key
  return sessions[0]?.key ?? ''
}

async function copyText(text: string, successMessage: string) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      toast(successMessage, 'success')
      return
    }
  } catch {
    // ignore and fall back to info toast
  }
  toast(text, 'info', 5000)
}

export default function ChatConsole() {
  const navigate = useNavigate()
  const connected = useGatewayStore((s) => s.connected)
  const gatewayAgents = useGatewayStore((s) => s.agents)
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [selectedKey, setSelectedKey] = useState('')
  const [targetAgentId, setTargetAgentId] = useState('main')
  const [lines, setLines] = useState<ChatLine[]>([])
  const [draft, setDraft] = useState('')
  const [sessionQuery, setSessionQuery] = useState('')
  const [messageQuery, setMessageQuery] = useState('')
  const [messageFilter, setMessageFilter] = useState<MessageFilter>('all')
  const [loadingSessions, setLoadingSessions] = useState(true)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [sending, setSending] = useState(false)
  const [promotingTask, setPromotingTask] = useState(false)
  const [creating, setCreating] = useState(false)
  const [resettingSession, setResettingSession] = useState(false)
  const [deletingSession, setDeletingSession] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastRiskActionSummary, setLastRiskActionSummary] = useState<string | null>(null)
  const [latestPromotedTaskKey, setLatestPromotedTaskKey] = useState('')
  const [selectedPromoteLineId, setSelectedPromoteLineId] = useState('')
  const selectedKeyRef = useRef(selectedKey)
  const messageListRef = useRef<HTMLDivElement | null>(null)
  const topMessageMarkerRef = useRef('')
  const mutationsBlocked = readOnly || !allowMutations
  const mutationBlockedText = readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作'

  const selectSession = useCallback((sessionKey: string) => {
    selectedKeyRef.current = sessionKey
    setSelectedKey(sessionKey)
  }, [])

  const scrollMessagesToTop = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = messageListRef.current
    if (!el) return
    window.requestAnimationFrame(() => {
      el.scrollTo({ top: 0, behavior })
    })
  }, [])

  useEffect(() => {
    selectedKeyRef.current = selectedKey
  }, [selectedKey])

  const selectedSession = useMemo(
    () => sessions.find((s) => s.key === selectedKey) ?? null,
    [sessions, selectedKey],
  )

  const agentIds = useMemo(() => {
    const fromGateway = Array.isArray(gatewayAgents)
      ? gatewayAgents
          .map((x) => {
            const agent = x as { agentId?: string; id?: string }
            return String(agent.agentId ?? agent.id ?? '').trim()
          })
          .filter(Boolean)
      : []
    return Array.from(new Set(['main', ...fromGateway]))
  }, [gatewayAgents])

  const latestSessionByAgent = useMemo(() => {
    const map = new Map<string, SessionRow>()
    for (const session of sessions) {
      const agentId = parseSessionAgentId(session.key)
      const current = map.get(agentId)
      const currentTs =
        typeof current?.updatedAt === 'number' ? current.updatedAt : Date.parse(String(current?.updatedAt ?? ''))
      const nextTs =
        typeof session.updatedAt === 'number' ? session.updatedAt : Date.parse(String(session.updatedAt ?? ''))
      if (!current || (Number.isNaN(currentTs) ? 0 : currentTs) <= (Number.isNaN(nextTs) ? 0 : nextTs)) {
        map.set(agentId, session)
      }
    }
    return map
  }, [sessions])

  const latestUserLine = useMemo(() => {
    return lines.find((line) => {
      const role = line.role.toLowerCase()
      return role === 'user' || role === 'human'
    }) ?? null
  }, [lines])

  const promotableHistoryLines = useMemo(() => {
    return lines
      .filter((line) => {
        const role = line.role.toLowerCase()
        return (role === 'user' || role === 'human') && line.content.trim()
      })
      .slice(0, 5)
  }, [lines])

  const selectedPromoteLine = useMemo(
    () => promotableHistoryLines.find((line) => line.id === selectedPromoteLineId) ?? null,
    [promotableHistoryLines, selectedPromoteLineId],
  )

  const promotableTaskText = useMemo(() => {
    const draftText = draft.trim()
    if (draftText) return draftText
    const historyText = (selectedPromoteLine?.content ?? latestUserLine?.content ?? '').trim()
    return historyText
  }, [draft, latestUserLine, selectedPromoteLine])

  const filteredSessions = useMemo(() => {
    const keyword = sessionQuery.trim().toLowerCase()
    if (!keyword) return sessions
    return sessions.filter((session) => {
      const haystack = [
        sessionLabel(session),
        session.key,
        session.modelProvider,
        session.model,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(keyword)
    })
  }, [sessionQuery, sessions])

  const filteredLines = useMemo(() => {
    const keyword = messageQuery.trim().toLowerCase()
    return lines.filter((line) => {
      const roleLower = line.role.toLowerCase()
      const roleMatched =
        messageFilter === 'all' ||
        (messageFilter === 'user' && (roleLower === 'user' || roleLower === 'human')) ||
        (messageFilter === 'assistant' && roleLower !== 'user' && roleLower !== 'human')
      if (!roleMatched) return false
      if (!keyword) return true
      return `${line.role} ${line.content} ${line.time}`.toLowerCase().includes(keyword)
    })
  }, [lines, messageFilter, messageQuery])

  const messageFilterLabel = useMemo(() => {
    if (messageFilter === 'user') return '仅用户消息'
    if (messageFilter === 'assistant') return '仅助手消息'
    return '全部消息'
  }, [messageFilter])

  useEffect(() => {
    if (promotableHistoryLines.length === 0) {
      if (selectedPromoteLineId) setSelectedPromoteLineId('')
      return
    }
    if (!selectedPromoteLineId || !promotableHistoryLines.some((line) => line.id === selectedPromoteLineId)) {
      setSelectedPromoteLineId(promotableHistoryLines[0]?.id ?? '')
    }
  }, [promotableHistoryLines, selectedPromoteLineId])

  useEffect(() => {
    if (!agentIds.includes(targetAgentId)) {
      setTargetAgentId(agentIds[0] ?? 'main')
    }
  }, [agentIds, targetAgentId])

  useEffect(() => {
    if (!selectedSession) return
    const sessionAgentId = parseSessionAgentId(selectedSession.key)
    if (sessionAgentId !== targetAgentId) {
      setTargetAgentId(sessionAgentId)
    }
  }, [selectedSession, targetAgentId])

  useEffect(() => {
    topMessageMarkerRef.current = ''
    scrollMessagesToTop('auto')
  }, [scrollMessagesToTop, selectedKey])

  useEffect(() => {
    if (loadingMessages) return
    const topLineId = lines[0]?.id ?? ''
    const marker = selectedKey ? `${selectedKey}:${topLineId}` : ''
    if (!marker) {
      topMessageMarkerRef.current = ''
      scrollMessagesToTop('auto')
      return
    }
    if (topMessageMarkerRef.current === marker) return
    const behavior: ScrollBehavior = topMessageMarkerRef.current ? 'smooth' : 'auto'
    topMessageMarkerRef.current = marker
    scrollMessagesToTop(behavior)
  }, [lines, loadingMessages, scrollMessagesToTop, selectedKey])

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true)
    setError(null)
    try {
      const res = await api.sessions()
      const list = normalizeSessionsPayload(res).sort((a, b) => {
        const aa = typeof a.updatedAt === 'number' ? a.updatedAt : Date.parse(String(a.updatedAt ?? ''))
        const bb = typeof b.updatedAt === 'number' ? b.updatedAt : Date.parse(String(b.updatedAt ?? ''))
        return (Number.isNaN(bb) ? 0 : bb) - (Number.isNaN(aa) ? 0 : aa)
      })
      setSessions(list)
      const nextSelected =
        selectedKeyRef.current && list.some((session) => session.key === selectedKeyRef.current)
          ? selectedKeyRef.current
          : defaultSessionKey(list)
      selectSession(nextSelected)
      return list
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载会话失败')
      setSessions([])
      selectSession('')
      return []
    } finally {
      setLoadingSessions(false)
    }
  }, [selectSession])

  const loadMessages = useCallback(async (
    sessionKey: string,
    options?: { retry?: number; retryDelayMs?: number; minLines?: number },
  ) => {
    if (!sessionKey) {
      setLines([])
      return []
    }
    setLoadingMessages(true)
    setError(null)
    try {
      const retry = options?.retry ?? 0
      const retryDelayMs = options?.retryDelayMs ?? 700
      const minLines = options?.minLines ?? 0
      let nextLines: ChatLine[] = []
      for (let attempt = 0; attempt <= retry; attempt += 1) {
        const res = await api.rpc('chat.history', { sessionKey, limit: 40 })
        nextLines = normalizeChatHistoryRpc(res)
        if (nextLines.length >= minLines || attempt === retry) break
        await sleep(retryDelayMs)
      }
      if (selectedKeyRef.current === sessionKey) {
        setLines(nextLines)
      }
      return nextLines
    } catch (e) {
      if (selectedKeyRef.current === sessionKey) {
        setLines([])
      }
      setError(e instanceof Error ? e.message : '加载消息失败')
      return []
    } finally {
      setLoadingMessages(false)
    }
  }, [])

  const handleRefresh = useCallback(async () => {
    const nextSessions = await loadSessions()
    const currentKey = selectedKeyRef.current || defaultSessionKey(nextSessions)
    if (currentKey) {
      await loadMessages(currentKey)
    }
  }, [loadMessages, loadSessions])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  useEffect(() => {
    void loadMessages(selectedKey)
  }, [selectedKey, loadMessages])

  useEffect(() => {
    if (!targetAgentId) return
    if (selectedKey && parseSessionAgentId(selectedKey) === targetAgentId) return
    const latest = latestSessionByAgent.get(targetAgentId)
    setSelectedKey(latest?.key ?? '')
  }, [latestSessionByAgent, selectedKey, targetAgentId])

  const createPanelSessionKey = useCallback((agentId: string) => {
    return `agent:${agentId}:panel:chat:${Date.now()}`
  }, [])

  const createPanelTaskSessionKey = useCallback((agentId: string) => {
    return `agent:${agentId}:panel:task:${Date.now()}`
  }, [])

  const handleCreateSession = useCallback(async (agentId: string) => {
    const sessionKey = createPanelSessionKey(agentId)
    setCreating(true)
    setError(null)
    try {
      const res = (await api.sessionCreate(sessionKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '创建会话失败')
      await loadSessions()
      selectSession(sessionKey)
      await loadMessages(sessionKey)
      toast('已创建新的面板会话', 'success')
      return sessionKey
    } catch (e) {
      const msg = e instanceof Error ? e.message : '创建会话失败'
      setError(msg)
      toast(msg, 'error')
      return null
    } finally {
      setCreating(false)
    }
  }, [createPanelSessionKey, loadMessages, loadSessions, selectSession])

  const handleSelectMainSession = useCallback(() => {
    const main = sessions.find((s) => s.key === 'agent:main:main')
    if (!main) {
      toast('当前没有检测到主会话', 'error')
      return
    }
    selectSession(main.key)
    setTargetAgentId('main')
  }, [selectSession, sessions])

  const handleSend = async () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const message = draft.trim()
    if (!message) {
      toast('请输入消息内容', 'error')
      return
    }
    setSending(true)
    setError(null)
    try {
      let targetKey = selectedKey
      if (!targetKey || parseSessionAgentId(targetKey) !== targetAgentId) {
        targetKey = latestSessionByAgent.get(targetAgentId)?.key ?? ''
      }
      let res: { ok?: boolean; error?: string }
      if (!targetKey) {
        const newKey = createPanelSessionKey(targetAgentId)
        const sendRes = (await api.chatSend(newKey, message, crypto.randomUUID())) as { ok?: boolean; error?: string }
        if (sendRes.ok === false) throw new Error(sendRes.error || '发送失败')
        targetKey = newKey
        await loadSessions()
        selectSession(newKey)
        res = sendRes
      } else {
        res = (await api.sessionSend(targetKey, message)) as { ok?: boolean; error?: string }
      }
      if (res.ok === false) throw new Error(res.error || '发送失败')
      setDraft('')
      selectSession(targetKey)
      toast('消息已发送', 'success')
      await Promise.all([
        loadSessions(),
        loadMessages(targetKey, { retry: 5, retryDelayMs: 800, minLines: 1 }),
      ])
    } catch (e) {
      const msg = e instanceof Error ? e.message : '发送失败'
      setError(msg)
      toast(msg, 'error')
    } finally {
      setSending(false)
    }
  }

  const handlePromoteToTask = async () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const message = promotableTaskText.trim()
    if (!message) {
      toast('请输入消息内容，或先选择一条可升级的用户消息', 'error')
      return
    }
    setPromotingTask(true)
    setError(null)
    try {
      const newKey = createPanelTaskSessionKey(targetAgentId)
      const res = (await api.chatSend(newKey, message, crypto.randomUUID())) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '任务升级失败')
      selectSession(newKey)
      setLatestPromotedTaskKey(newKey)
      if (draft.trim()) setDraft('')
      toast(`已升级为 ${targetAgentId} 的任务会话`, 'success')
      await Promise.all([
        loadSessions(),
        loadMessages(newKey, { retry: 5, retryDelayMs: 800, minLines: 1 }),
      ])
    } catch (e) {
      const msg = e instanceof Error ? e.message : '任务升级失败'
      setError(msg)
      toast(msg, 'error')
    } finally {
      setPromotingTask(false)
    }
  }

  const handleResetSession = async () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    if (!selectedKey) {
      toast('请先选择会话', 'error')
      return
    }
    setResettingSession(true)
    setError(null)
    try {
      const res = (await api.sessionReset(selectedKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '重置失败')
      setLastRiskActionSummary(`已重置会话：${selectedKey}`)
      toast('会话已重置', 'success')
      await Promise.all([loadMessages(selectedKey), loadSessions()])
    } catch (e) {
      const msg = e instanceof Error ? e.message : '重置失败'
      setError(msg)
      toast(msg, 'error')
    } finally {
      setResettingSession(false)
    }
  }

  const handleDeleteSession = async () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    if (!selectedKey) {
      toast('请先选择会话', 'error')
      return
    }
    setDeletingSession(true)
    setError(null)
    try {
      const deletingKey = selectedKey
      const res = (await api.sessionDelete(deletingKey)) as { ok?: boolean; error?: string }
      if (res.ok === false) throw new Error(res.error || '删除失败')
      const nextSessionsRes = await api.sessions()
      const nextSessions = normalizeSessionsPayload(nextSessionsRes).sort((a, b) => {
        const aa = typeof a.updatedAt === 'number' ? a.updatedAt : Date.parse(String(a.updatedAt ?? ''))
        const bb = typeof b.updatedAt === 'number' ? b.updatedAt : Date.parse(String(b.updatedAt ?? ''))
        return (Number.isNaN(bb) ? 0 : bb) - (Number.isNaN(aa) ? 0 : aa)
      })
      setSessions(nextSessions)
      selectSession(defaultSessionKey(nextSessions.filter((session) => session.key !== deletingKey)))
      setLines([])
      setLastRiskActionSummary(`已删除会话：${deletingKey}`)
      toast('会话已删除', 'success')
    } catch (e) {
      const msg = e instanceof Error ? e.message : '删除失败'
      setError(msg)
      toast(msg, 'error')
    } finally {
      setDeletingSession(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-6 xl:overflow-hidden">
      <div className="shrink-0 space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">对话面板</h1>
            <p className="text-sm text-muted-foreground mt-1">
              在控制面板内直接查看会话历史，并向主 Agent 或其他 Agent 的会话发送消息。
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={loadingSessions || sending}>
            <RefreshCw className={cn('w-4 h-4 mr-2', loadingSessions && 'animate-spin')} />
            刷新
          </Button>
        </div>

        <PanelAuditStrip
          scope="session"
          label="删除 / 重置会话、发送消息等经后端审计的事件摘要；关闭后仍可在协作页事件流中查看后续推送。"
        />

        <Card className="border-dashed">
          <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-sm">
              <p className="font-medium">当前为 Chat Console 第一版</p>
              <p className="text-muted-foreground text-xs mt-1">
                已基于 `sessions.list`、`chat.history`、`sessions.send`、`chat.send` 实现消息收发。当前版本支持目标 Agent 选择、自动归位最近会话，并可将聊天内容直接升级为任务会话。
              </p>
            </div>
            <Badge variant={connected ? 'success' : 'secondary'}>
              {connected ? 'Gateway 已连接' : 'Gateway 未连接'}
            </Badge>
          </CardContent>
        </Card>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      <div className="grid flex-1 min-h-0 grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-4 xl:overflow-hidden">
        <Card className="min-h-[560px] xl:min-h-0 h-full flex flex-col overflow-hidden">
          <CardHeader>
            <CardTitle className="text-base">会话列表</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 min-h-0 flex flex-col overflow-hidden p-0">
            <div className="shrink-0 bg-card/95 supports-[backdrop-filter]:bg-card/85 backdrop-blur border-b">
              <div className="p-4 space-y-3">
                <div className="rounded-lg border p-3 space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs text-muted-foreground">新会话目标 Agent</label>
                    <select
                      className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                      value={targetAgentId}
                      onChange={(e) => setTargetAgentId(e.target.value)}
                      disabled={creating || sending}
                    >
                      {agentIds.map((agentId) => (
                        <option key={agentId} value={agentId}>
                          {agentId === 'main' ? '主 Agent（main）' : agentId}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {latestSessionByAgent.get(targetAgentId)
                      ? `已自动归位到 ${targetAgentId} 的最近会话`
                      : `当前目标 ${targetAgentId} 暂无会话，发送时会自动创建面板会话`}
                  </p>
                  <div className="flex gap-2 flex-col sm:flex-row">
                    <Button variant="outline" size="sm" className="flex-1" onClick={() => void handleCreateSession(targetAgentId)} disabled={creating || sending || mutationsBlocked}>
                      {creating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                      新建会话
                    </Button>
                    <Button variant="outline" size="sm" className="sm:w-auto" onClick={handleSelectMainSession} disabled={creating || sending}>
                      切到主会话
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">搜索会话</label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      className="w-full h-9 pl-9 pr-9 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                      value={sessionQuery}
                      onChange={(e) => setSessionQuery(e.target.value)}
                      placeholder="按名称、Key、模型搜索"
                    />
                    {sessionQuery.trim() ? (
                      <button
                        type="button"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        onClick={() => setSessionQuery('')}
                        aria-label="清空会话搜索"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-[11px] text-muted-foreground">
                    当前显示 {filteredSessions.length} / {sessions.length} 个会话
                  </p>
                  <Badge variant="secondary" className="text-[10px]">
                    最近更新在上
                  </Badge>
                </div>
              </div>
            </div>
            <div
              className="scrollbar-prominent flex-1 min-h-0 overflow-y-scroll p-4 pr-2 space-y-3"
              style={{ scrollbarGutter: 'stable' }}
            >
              {loadingSessions ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  加载会话…
                </div>
              ) : sessions.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-muted/30 py-10 text-center text-sm text-muted-foreground">
                  暂无可用会话
                </div>
              ) : filteredSessions.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-muted/30 py-10 text-center text-sm text-muted-foreground">
                  没有匹配的会话
                </div>
              ) : (
                filteredSessions.map((session) => {
                  const active = session.key === selectedKey
                  return (
                    <button
                      key={session.key}
                      type="button"
                      onClick={() => selectSession(session.key)}
                      className={cn(
                        'w-full text-left rounded-lg border p-3 transition-colors',
                        active
                          ? 'border-primary bg-primary/5 ring-1 ring-primary/30 shadow-sm shadow-primary/10'
                          : 'hover:bg-accent',
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{sessionLabel(session)}</p>
                          <p className="text-[11px] text-muted-foreground font-mono truncate mt-1">{session.key}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0 mt-0.5">
                          <MessageSquare className={cn('w-4 h-4', active ? 'text-primary' : 'text-muted-foreground')} />
                          {active ? (
                            <Badge variant="success" className="text-[10px]">
                              当前
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground mt-2 gap-2">
                        <span className="truncate">
                          {[session.modelProvider, session.model].filter(Boolean).join(' / ') || '—'}
                        </span>
                        <span className="shrink-0">{formatUpdatedAt(session.updatedAt)}</span>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="min-h-[560px] xl:min-h-0 h-full flex flex-col overflow-hidden">
          <CardHeader className="border-b">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-2">
                <CardTitle className="text-base flex items-center gap-2 flex-wrap">
                  <Bot className="w-4 h-4" />
                  <span>{selectedSession ? sessionLabel(selectedSession) : '未选择会话'}</span>
                  <Badge variant={selectedSession ? 'success' : 'secondary'} className="text-[10px]">
                    {selectedSession ? '当前查看中' : '未锁定会话'}
                  </Badge>
                </CardTitle>
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                  {selectedSession ? (
                    <>
                      <span className="rounded-full border bg-muted/40 px-2 py-0.5">
                        最近更新：{formatUpdatedAt(selectedSession.updatedAt)}
                      </span>
                      <span className="rounded-full border bg-muted/40 px-2 py-0.5">
                        模型：{[selectedSession.modelProvider, selectedSession.model].filter(Boolean).join(' / ') || '—'}
                      </span>
                    </>
                  ) : (
                    <span className="rounded-full border bg-muted/40 px-2 py-0.5">
                      请选择左侧会话后查看对话详情
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <HighRiskActionButton
                  variant="outline"
                  size="sm"
                  className="min-w-[112px]"
                  idleLabel="重置会话"
                  confirmLabel="确认重置"
                  busyLabel="重置中…"
                  riskLabel="上下文清空"
                  riskText={selectedKey ? `会话键：${selectedKey}。再次点击将清空当前上下文并重新开始，但会话入口仍会保留。` : '再次点击将重置当前会话上下文。'}
                  icon={<RotateCcw className="w-4 h-4" />}
                  loading={resettingSession}
                  disabled={!selectedKey || resettingSession || deletingSession || sending || promotingTask || mutationsBlocked}
                  onConfirm={handleResetSession}
                />
                <HighRiskActionButton
                  variant="outline"
                  size="sm"
                  className="min-w-[112px] text-destructive"
                  idleLabel="删除会话"
                  confirmLabel="确认删除"
                  busyLabel="删除中…"
                  riskLabel="不可恢复"
                  riskMeta="会话记录将从网关移除"
                  riskText={selectedKey ? `会话键：${selectedKey}。再次点击将从网关删除该会话记录，此操作通常不可恢复。` : '再次点击将删除当前会话记录，此操作通常不可恢复。'}
                  icon={<Trash2 className="w-4 h-4" />}
                  loading={deletingSession}
                  disabled={!selectedKey || deletingSession || resettingSession || sending || promotingTask || mutationsBlocked}
                  tone="danger"
                  onConfirm={handleDeleteSession}
                />
              </div>
            </div>
            {selectedSession ? (
              <p className="text-[11px] text-muted-foreground font-mono break-all">{selectedSession.key}</p>
            ) : null}
            <div className="text-[11px] text-muted-foreground space-y-1">
              <p>风险提示：`重置会话` 会清空当前上下文但保留会话入口；`删除会话` 会删除会话记录，通常不可恢复。</p>
                {mutationsBlocked ? <p>当前限制：{mutationBlockedText}</p> : null}
              {lastRiskActionSummary ? (
                <p>最近一次高风险操作：{lastRiskActionSummary}</p>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="flex-1 min-h-0 flex flex-col overflow-hidden p-0">
            <div className="shrink-0 bg-card/95 supports-[backdrop-filter]:bg-card/85 backdrop-blur border-b">
              <div className="p-4 space-y-3 border-b">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <label className="text-xs text-muted-foreground">发送消息</label>
                    {draft.trim() ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => setDraft('')}
                        disabled={sending || creating || promotingTask}
                      >
                        <X className="w-3.5 h-3.5 mr-1" />
                        清空草稿
                      </Button>
                    ) : null}
                  </div>
                  <textarea
                    className="w-full h-28 p-3 rounded-lg border bg-background text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/50"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      selectedKey && parseSessionAgentId(selectedKey) === targetAgentId
                        ? `输入要发送给 ${targetAgentId} 当前会话的消息...`
                        : `当前未锁定 ${targetAgentId} 会话，将自动归位或新建面板会话后发送`
                    }
                    disabled={sending || creating}
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-xs font-medium">可升级为任务的历史用户消息</p>
                    <p className="text-[11px] text-muted-foreground">
                      最多展示最近 5 条用户消息；输入框有内容时，仍优先使用输入框
                    </p>
                  </div>
                  {promotableHistoryLines.length > 0 ? (
                    <div className="space-y-2">
                      {promotableHistoryLines.map((line) => {
                        const active = line.id === selectedPromoteLineId
                        return (
                          <button
                            key={line.id}
                            type="button"
                            onClick={() => setSelectedPromoteLineId(line.id)}
                            className={cn(
                              'w-full text-left rounded-lg border px-3 py-2 transition-colors',
                              active ? 'border-primary bg-primary/5' : 'hover:bg-accent',
                            )}
                            disabled={sending || creating || promotingTask}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-[11px] text-muted-foreground">{line.time || '历史消息'}</span>
                              {active ? (
                                <Badge variant="success" className="text-[10px]">
                                  已选中
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-sm mt-1 whitespace-pre-wrap break-words line-clamp-3">
                              {line.content}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed bg-muted/30 py-4 text-center text-sm text-muted-foreground">
                      当前暂无可用于升级任务的历史用户消息
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-xs text-muted-foreground break-all">
                    {selectedSession && parseSessionAgentId(selectedSession.key) === targetAgentId
                      ? `当前会话：${selectedSession.key}`
                      : latestSessionByAgent.get(targetAgentId)?.key
                        ? `发送时将自动归位到：${latestSessionByAgent.get(targetAgentId)?.key}`
                        : `当前未选择会话，发送时将自动创建 agent:${targetAgentId}:panel:chat:*`}
                  </p>
                  <div className="flex gap-2 flex-wrap w-full sm:w-auto">
                    <Button
                      variant="outline"
                      className="flex-1 sm:flex-none"
                      onClick={() => void handlePromoteToTask()}
                      disabled={!promotableTaskText.trim() || promotingTask || sending || creating || mutationsBlocked}
                    >
                      {promotingTask ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : null}
                      升级为任务
                    </Button>
                    <Button className="flex-1 sm:flex-none" onClick={() => void handleSend()} disabled={!draft.trim() || sending || creating || promotingTask || mutationsBlocked}>
                      {sending ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : (
                        <SendHorizonal className="w-4 h-4 mr-2" />
                      )}
                      发送
                    </Button>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {draft.trim()
                    ? '将使用当前输入框内容升级为任务'
                    : selectedPromoteLine?.content
                      ? '输入框为空时，将使用当前选中的历史用户消息升级为任务'
                      : latestUserLine?.content
                        ? '输入框为空时，可将最近一条用户消息直接升级为任务'
                        : '当前暂无可升级为任务的内容'}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  升级后的“查看协作追踪”仅会跳到对应会话的交接链路并自动高亮，不代表人工介入审批状态已同步到远端。
                </p>
                {!draft.trim() && selectedPromoteLine?.content ? (
                  <div className="rounded-lg border bg-muted/30 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">当前选中的升级内容</p>
                    <p className="text-sm mt-1 whitespace-pre-wrap break-words">{selectedPromoteLine.content}</p>
                  </div>
                ) : null}
                {!draft.trim() && !selectedPromoteLine?.content && latestUserLine?.content ? (
                  <p className="text-[11px] text-muted-foreground">
                    当前将回退使用最近一条用户消息升级为任务
                  </p>
                ) : null}
                {latestPromotedTaskKey ? (
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs"
                      onClick={() =>
                        navigate(
                          `/collaboration?tab=handoff&sessionKey=${encodeURIComponent(latestPromotedTaskKey)}&highlightSession=${encodeURIComponent(latestPromotedTaskKey)}`,
                        )
                      }
                    >
                      查看协作链路（自动高亮）
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="px-4 py-3 space-y-3">
              <div className="rounded-lg border bg-muted/30 px-3 py-2">
                <div className="flex items-center gap-2 flex-wrap text-[11px]">
                  <Badge variant={selectedSession ? 'success' : 'secondary'} className="text-[10px]">
                    {selectedSession ? '当前会话' : '未选择会话'}
                  </Badge>
                  <span className="font-medium truncate max-w-full">
                    {selectedSession ? sessionLabel(selectedSession) : '请先选择左侧会话'}
                  </span>
                  <span className="text-muted-foreground">|</span>
                  <span className="text-muted-foreground">筛选：{messageFilterLabel}</span>
                  {messageQuery.trim() ? (
                    <>
                      <span className="text-muted-foreground">|</span>
                      <span className="text-muted-foreground break-all">搜索：{messageQuery.trim()}</span>
                    </>
                  ) : null}
                  <span className="text-muted-foreground">|</span>
                  <span className="text-muted-foreground">排序：最新在上</span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-[11px] text-muted-foreground">
                  可快速恢复为默认消息视图：空搜索 + 全部消息
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => {
                    setMessageQuery('')
                    setMessageFilter('all')
                  }}
                  disabled={!messageQuery.trim() && messageFilter === 'all'}
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1" />
                  恢复默认
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_160px] gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">搜索消息</label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      className="w-full h-9 pl-9 pr-9 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                      value={messageQuery}
                      onChange={(e) => setMessageQuery(e.target.value)}
                      placeholder="按角色、时间、内容搜索"
                    />
                    {messageQuery.trim() ? (
                      <button
                        type="button"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        onClick={() => setMessageQuery('')}
                        aria-label="清空消息搜索"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">消息筛选</label>
                  <select
                    className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                    value={messageFilter}
                    onChange={(e) => setMessageFilter(e.target.value as MessageFilter)}
                  >
                    <option value="all">全部消息</option>
                    <option value="user">仅用户消息</option>
                    <option value="assistant">仅助手消息</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-[11px] text-muted-foreground">
                  当前显示 {filteredLines.length} / {lines.length} 条消息
                </p>
                <Badge variant="secondary" className="text-[10px]">
                  最新在上
                </Badge>
              </div>
            </div>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden px-4 pb-4">
              <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-background/70 shadow-sm">
                <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-4 py-2 shrink-0">
                  <p className="text-xs font-medium">历史记录</p>
                  <p className="text-[11px] text-muted-foreground">滚动条固定在此框内</p>
                </div>
                <div
                  ref={messageListRef}
                  className="scrollbar-prominent h-full min-h-0 overflow-y-scroll p-4 pr-3 space-y-3"
                  style={{ scrollbarGutter: 'stable both-edges' }}
                >
                  {loadingMessages ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-10 justify-center">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      加载消息…
                    </div>
                  ) : !selectedKey ? (
                    <div className="rounded-lg border border-dashed bg-muted/30 py-14 text-center text-sm text-muted-foreground">
                      请先选择一个会话
                    </div>
                  ) : lines.length === 0 ? (
                    <div className="rounded-lg border border-dashed bg-muted/30 py-14 text-center text-sm text-muted-foreground">
                      暂无消息记录
                    </div>
                  ) : filteredLines.length === 0 ? (
                    <div className="rounded-lg border border-dashed bg-muted/30 py-14 text-center text-sm text-muted-foreground">
                      当前筛选条件下没有匹配的消息
                    </div>
                  ) : (
                    filteredLines.map((msg) => {
                      const roleLower = msg.role.toLowerCase()
                      const isUser = roleLower === 'user' || roleLower === 'human'
                      return (
                        <div key={msg.id} className={cn('flex gap-3', isUser ? 'flex-row' : 'flex-row-reverse')}>
                          <div
                            className={cn(
                              'w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0',
                              isUser ? 'bg-primary/20 text-primary' : 'bg-secondary text-secondary-foreground',
                            )}
                          >
                            {msg.role.slice(0, 1).toUpperCase()}
                          </div>
                          <div className="max-w-[88%] sm:max-w-[76%] space-y-1">
                            <div className={cn('flex items-center gap-2 text-[11px] flex-wrap', !isUser && 'flex-row-reverse')}>
                              <span className="font-medium">{msg.role}</span>
                              {msg.time ? (
                                <>
                                  <span className="text-muted-foreground">·</span>
                                  <span className="text-muted-foreground">{msg.time}</span>
                                </>
                              ) : null}
                            </div>
                            <div
                              className={cn(
                                'rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap break-words',
                                isUser ? 'bg-primary text-primary-foreground' : 'bg-muted',
                              )}
                            >
                              {msg.content || '（空消息）'}
                            </div>
                            <div className={cn('flex gap-2 flex-wrap', !isUser && 'justify-end')}>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => void copyText(msg.content || '', '消息内容已复制')}
                              >
                                <Copy className="w-3 h-3 mr-1" />
                                复制
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => {
                                  setDraft(msg.content || '')
                                  toast('已将消息内容带入输入框', 'success')
                                }}
                              >
                                复用到输入框
                              </Button>
                              {isUser ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={() => {
                                    setSelectedPromoteLineId(msg.id)
                                    toast('已选为任务升级内容', 'success')
                                  }}
                                >
                                  设为升级内容
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
