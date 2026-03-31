import { useEffect, useMemo, useState } from 'react'
import { Loader2, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TabsContent } from '@/components/ui/tabs'
import {
  hierarchyLabel,
  preferredTaskSession,
  resolveSessionAgentId,
  sessionDisplayLabel,
  sessionUpdatedMs,
  type AgentInfo,
  type GatewaySessionRow,
} from '@/lib/agent-matrix'
import { api } from '@/lib/api'

interface TaskTargetAgentOption {
  id: string
  name: string
  role: string
  hierarchyKind: AgentInfo['hierarchyKind']
  sessionCount: number
}

interface AgentDetailTaskTabProps {
  agent: AgentInfo
  allAgents: AgentInfo[]
  sessions: GatewaySessionRow[]
  onRefresh: () => Promise<void>
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentDetailTaskTab({
  agent,
  allAgents,
  sessions,
  onRefresh,
  mutationBlocked,
  mutationBlockedText,
}: AgentDetailTaskTabProps) {
  const [taskInput, setTaskInput] = useState('')
  const [taskTargetAgentId, setTaskTargetAgentId] = useState(agent.id)
  const [taskSessionKey, setTaskSessionKey] = useState(agent.taskSessionKey ?? '')
  const [taskSendMode, setTaskSendMode] = useState<'existing' | 'new_panel'>(agent.taskSessionKey ? 'existing' : 'new_panel')
  const [taskSending, setTaskSending] = useState(false)
  const [taskSendError, setTaskSendError] = useState<string | null>(null)
  const [taskSendSuccess, setTaskSendSuccess] = useState<string | null>(null)

  const taskTargetAgents = useMemo(() => {
    const seen = new Set<string>()
    const ordered = [
      ...allAgents.filter((item) => item.id === agent.id),
      ...allAgents.filter((item) => item.id === 'main' && item.id !== agent.id),
      ...allAgents.filter((item) => item.id !== agent.id && item.id !== 'main'),
    ]
    return ordered.reduce<TaskTargetAgentOption[]>((acc, item) => {
      if (!item.id || seen.has(item.id)) return acc
      seen.add(item.id)
      acc.push({
        id: item.id,
        name: item.name,
        role: item.role,
        hierarchyKind: item.hierarchyKind,
        sessionCount: item.sessionCount,
      })
      return acc
    }, [])
  }, [agent.id, allAgents])

  const selectedTargetAgent =
    taskTargetAgents.find((item) => item.id === taskTargetAgentId) ??
    taskTargetAgents[0] ??
    { id: agent.id, name: agent.name, role: agent.role, hierarchyKind: agent.hierarchyKind, sessionCount: agent.sessionCount }

  const targetSessions = useMemo(() => {
    return sessions
      .filter((item) => resolveSessionAgentId(item) === selectedTargetAgent.id && item.key)
      .sort((a, b) => sessionUpdatedMs(b) - sessionUpdatedMs(a))
  }, [selectedTargetAgent.id, sessions])

  const preferredTargetSession = useMemo(
    () => preferredTaskSession(targetSessions, selectedTargetAgent.id),
    [selectedTargetAgent.id, targetSessions],
  )

  useEffect(() => {
    setTaskInput('')
    setTaskTargetAgentId(agent.id)
    setTaskSessionKey(agent.taskSessionKey ?? '')
    setTaskSendMode(agent.taskSessionKey ? 'existing' : 'new_panel')
    setTaskSendError(null)
    setTaskSendSuccess(null)
  }, [agent.id, agent.taskSessionKey])

  useEffect(() => {
    if (!taskTargetAgents.some((item) => item.id === taskTargetAgentId)) {
      setTaskTargetAgentId(taskTargetAgents[0]?.id ?? agent.id)
    }
  }, [agent.id, taskTargetAgentId, taskTargetAgents])

  useEffect(() => {
    const preferredKey = preferredTargetSession?.key ?? ''
    setTaskSessionKey((prev) => {
      if (prev && targetSessions.some((item) => item.key === prev)) return prev
      return preferredKey
    })
    if (!targetSessions.length) {
      setTaskSendMode('new_panel')
      return
    }
    setTaskSendMode((prev) => (prev === 'new_panel' ? prev : 'existing'))
  }, [preferredTargetSession?.key, targetSessions])

  return (
    <TabsContent value="task" className="p-4 space-y-4">
      <div className="rounded-lg border p-4 space-y-3">
        <div>
          <p className="text-sm font-medium">向当前 Agent 发起任务</p>
          <p className="text-xs text-muted-foreground mt-1">
            通过已有会话键把任务消息发送到目标 Agent。若该 Agent 暂无主会话，当前版本不会强行创建会话。
          </p>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">目标 Agent</label>
          <select className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={selectedTargetAgent.id} onChange={(e) => {
            setTaskTargetAgentId(e.target.value)
            setTaskSendError(null)
            setTaskSendSuccess(null)
          }}>
            <optgroup label="当前上下文">
              {taskTargetAgents.filter((item) => item.id === agent.id).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}（当前 Agent）
                </option>
              ))}
            </optgroup>
            {taskTargetAgents.some((item) => item.hierarchyKind === 'main' && item.id !== agent.id) ? (
              <optgroup label="主 Agent">
                {taskTargetAgents.filter((item) => item.hierarchyKind === 'main' && item.id !== agent.id).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}（主 Agent）
                  </option>
                ))}
              </optgroup>
            ) : null}
            {taskTargetAgents.some((item) => item.hierarchyKind === 'subagent' && item.id !== agent.id) ? (
              <optgroup label="子代理">
                {taskTargetAgents.filter((item) => item.hierarchyKind === 'subagent' && item.id !== agent.id).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}（{item.role}）
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <p className="text-[11px] text-muted-foreground">
            当前选择：{selectedTargetAgent.name}（{hierarchyLabel(selectedTargetAgent.hierarchyKind)}，ID: {selectedTargetAgent.id}，检测到 {targetSessions.length} 个会话）
          </p>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">发送方式</label>
          <select className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={taskSendMode} onChange={(e) => {
            setTaskSendMode(e.target.value as 'existing' | 'new_panel')
            setTaskSendError(null)
            setTaskSendSuccess(null)
          }}>
            <option value="existing" disabled={targetSessions.length === 0}>发送到已有会话</option>
            <option value="new_panel">新建面板会话并发送</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">发送会话</label>
          <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm break-all">
            {taskSendMode === 'existing' ? (
              targetSessions.length > 0 ? (
                <div className="space-y-2">
                  <select className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50" value={taskSessionKey} onChange={(e) => {
                    setTaskSessionKey(e.target.value)
                    setTaskSendError(null)
                    setTaskSendSuccess(null)
                  }}>
                    {targetSessions.map((item) => (
                      <option key={item.key} value={item.key}>
                        {sessionDisplayLabel(item)}
                      </option>
                    ))}
                  </select>
                  <div className="text-xs text-muted-foreground">
                    {taskSessionKey || preferredTargetSession?.key || '暂无会话键'}
                  </div>
                  {preferredTargetSession?.key === taskSessionKey ? (
                    <div className="text-[11px] text-primary">当前已自动选中推荐会话</div>
                  ) : null}
                </div>
              ) : (
                <span className="text-muted-foreground">当前目标 Agent 暂无已有会话，请切换为“新建面板会话并发送”</span>
              )
            ) : (
              <>
                <div className="font-medium">将创建新的面板任务会话</div>
                <div className="text-xs text-muted-foreground mt-1">{`agent:${selectedTargetAgent.id}:panel:task:*`}</div>
              </>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">任务内容</label>
          <textarea className="w-full h-36 p-3 rounded-lg border bg-background text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/50" value={taskInput} onChange={(e) => {
            setTaskInput(e.target.value)
            if (taskSendError) setTaskSendError(null)
            if (taskSendSuccess) setTaskSendSuccess(null)
          }} placeholder={`例如：请让 ${selectedTargetAgent.name} 总结当前待办并给出下一步建议`} />
        </div>
        {taskSendError && <p className="text-xs text-destructive" role="alert">{taskSendError}</p>}
        {taskSendSuccess && <p className="text-xs text-emerald-600 dark:text-emerald-400" role="status">{taskSendSuccess}</p>}
        <Button className="w-full" size="sm" disabled={mutationBlocked || ((taskSendMode === 'existing' && !(taskSessionKey || preferredTargetSession?.key)) || !taskInput.trim() || taskSending)} onClick={() => {
          if (mutationBlocked) {
            setTaskSendError(mutationBlockedText)
            return
          }
          const message = taskInput.trim()
          if (!message) {
            setTaskSendError('请输入任务内容')
            return
          }
          setTaskSending(true)
          setTaskSendError(null)
          setTaskSendSuccess(null)
          void (async () => {
            try {
              let res: { ok?: boolean; error?: string }
              if (taskSendMode === 'existing') {
                const targetSessionKey = taskSessionKey || preferredTargetSession?.key
                if (!targetSessionKey) throw new Error('该 Agent 暂无可用会话，请改用新建面板会话')
                res = (await api.sessionSend(targetSessionKey, message)) as { ok?: boolean; error?: string }
              } else {
                const newKey = `agent:${selectedTargetAgent.id}:panel:task:${Date.now()}`
                res = (await api.chatSend(newKey, message, crypto.randomUUID())) as { ok?: boolean; error?: string }
              }
              if (res.ok === false) throw new Error(res.error || '发送失败')
              setTaskSendSuccess(
                taskSendMode === 'existing'
                  ? `任务已发送到 ${selectedTargetAgent.name} 的指定会话`
                  : `已为 ${selectedTargetAgent.name} 新建面板任务会话并发送`,
              )
              setTaskInput('')
              await onRefresh()
            } catch (e) {
              setTaskSendError(e instanceof Error ? e.message : '发送失败')
            } finally {
              setTaskSending(false)
            }
          })()
        }}>
          {taskSending ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 mr-1.5" />}
          发送任务
        </Button>
      </div>
    </TabsContent>
  )
}
