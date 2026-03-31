import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Brain, Copy, Edit, Loader2, RotateCcw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TabsContent } from '@/components/ui/tabs'
import { AgentPersonaDiffPanel } from '@/components/agent-matrix/AgentPersonaDiffPanel'
import { AgentPersonaFileSelector } from '@/components/agent-matrix/AgentPersonaFileSelector'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { SaveCheckPanel } from '@/components/SaveCheckPanel'
import { SaveStateNotice } from '@/components/SaveStateNotice'
import { extractIdentityPrompt, inspectPromptDraft, type AgentInfo } from '@/lib/agent-matrix'
import type { AgentPersonaSourcePayload } from '@/lib/agent-file-types'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'

interface SaveResult {
  ok: boolean
  error?: string
  savedMode?: 'remote_file' | 'local_draft'
  savedText?: string
  fileName?: string
}

interface AgentDetailPromptTabProps {
  agent: AgentInfo
  savedPrompt?: string
  onSavePrompt: (agentId: string, prompt: string, summary: string, fileName: string) => Promise<SaveResult>
  onCopyPromptToLocalDraft?: (agentId: string, text: string) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}

export function AgentDetailPromptTab({
  agent,
  savedPrompt,
  onSavePrompt,
  onCopyPromptToLocalDraft,
  mutationBlocked,
  mutationBlockedText,
}: AgentDetailPromptTabProps) {
  const [persona, setPersona] = useState<AgentPersonaSourcePayload | null>(null)
  const [selectedFileName, setSelectedFileName] = useState('IDENTITY.md')
  const [pendingFileSwitch, setPendingFileSwitch] = useState<string | null>(null)

  const [promptText, setPromptText] = useState('')
  const [promptBaseline, setPromptBaseline] = useState('')
  const [remoteSnapshot, setRemoteSnapshot] = useState('')
  const [promptLoading, setPromptLoading] = useState(true)
  const [promptSaving, setPromptSaving] = useState(false)
  const [promptSaveError, setPromptSaveError] = useState<string | null>(null)
  const [promptSavedSummary, setPromptSavedSummary] = useState<string | null>(null)
  const [promptSource, setPromptSource] = useState<'remote_file' | 'local_draft' | 'file_missing'>('file_missing')
  const [promptSourceHint, setPromptSourceHint] = useState<string | null>(null)
  const [promptUpdatedAtText, setPromptUpdatedAtText] = useState<string | null>(null)
  const hasPromptDraft = Boolean(savedPrompt?.trim())
  const savedPromptRef = useRef(savedPrompt)
  savedPromptRef.current = savedPrompt

  const preferredFileName = persona?.preferredFileName || 'IDENTITY.md'
  const editableNames = persona?.editableFileNames?.length ? persona.editableFileNames : ['IDENTITY.md']

  const promptDraftCheck = useMemo(
    () => inspectPromptDraft(promptBaseline, promptText),
    [promptBaseline, promptText],
  )
  const promptDirty = promptText !== promptBaseline

  useEffect(() => {
    if (promptDirty) {
      setPromptSaveError(null)
      setPromptSavedSummary(null)
    }
  }, [promptDirty])

  const applyLoadedContent = useCallback(
    (
      fileName: string,
      remoteText: string,
      fileExists: boolean,
      updatedAtMs: number | null,
      p: AgentPersonaSourcePayload,
    ) => {
      const localDraft = savedPromptRef.current
      const placeholder =
        localDraft ||
        `未能从网关加载系统提示词。你可在此填写「${agent.name}」的角色说明（仅本地草稿，需通过网关 API 保存）。`
      const useLocalOverlay = fileName === (p.preferredFileName || 'IDENTITY.md') && Boolean(localDraft?.trim())
      const next = useLocalOverlay ? localDraft! : remoteText || (fileExists ? '' : placeholder)
      const nextSource: typeof promptSource = useLocalOverlay
        ? 'local_draft'
        : fileExists && remoteText.trim()
          ? 'remote_file'
          : 'file_missing'
      setRemoteSnapshot(remoteText)
      setPromptText(next)
      setPromptBaseline(next)
      setPromptSource(nextSource)
      const fallbackHint = p.fallbackReason || null
      setPromptSourceHint(
        nextSource === 'local_draft'
          ? `当前优先显示面板本地草稿；远端文件：${fileName}${fallbackHint ? `；${fallbackHint}` : ''}`
          : nextSource === 'remote_file'
            ? `当前内容来自远端文件 ${fileName}${fallbackHint ? `；${fallbackHint}` : ''}`
            : `当前远端文件 ${fileName} 不存在，保存时将尝试创建${fallbackHint ? `；${fallbackHint}` : ''}`,
      )
      setPromptUpdatedAtText(
        typeof updatedAtMs === 'number' && Number.isFinite(updatedAtMs)
          ? new Date(updatedAtMs).toLocaleString('zh-CN')
          : null,
      )
    },
    [agent.name],
  )

  const loadFileFromGateway = useCallback(
    async (fileName: string, p: AgentPersonaSourcePayload, identityFallback: boolean) => {
      try {
        const file = await api.agentFileGet(agent.id, fileName)
        const remoteText = typeof file.content === 'string' ? file.content : ''
        const exists = file.exists !== false && !file.missing
        const updatedAtMs =
          typeof file.updatedAtMs === 'number' && Number.isFinite(file.updatedAtMs) ? file.updatedAtMs : null
        applyLoadedContent(fileName, remoteText, exists, updatedAtMs, p)
      } catch {
        if (!identityFallback || fileName !== (p.preferredFileName || 'IDENTITY.md')) {
          const localDraft = savedPromptRef.current
          const placeholder =
            localDraft ||
            `未能从网关加载系统提示词。你可在此填写「${agent.name}」的角色说明（仅本地草稿，需通过网关 API 保存）。`
          setRemoteSnapshot('')
          setPromptText(placeholder)
          setPromptBaseline(placeholder)
          setPromptSource(localDraft?.trim() ? 'local_draft' : 'file_missing')
          setPromptSourceHint(
            localDraft?.trim()
              ? '远端文件读取失败，当前使用本地草稿。'
              : `无法读取 ${fileName}，请检查 Gateway 是否暴露 agents.files.get。`,
          )
          setPromptUpdatedAtText(null)
          return
        }
        const identity = await api.agentIdentity(agent.id).catch(() => null)
        const identityText = (identity ? extractIdentityPrompt(identity) : '') ?? ''
        const localDraft = savedPromptRef.current
        const placeholder =
          localDraft ||
          `未能从网关加载系统提示词。你可在此填写「${agent.name}」的角色说明（仅本地草稿，需通过网关 API 保存）。`
        const next = localDraft || identityText || placeholder
        setRemoteSnapshot(identityText)
        setPromptText(next)
        setPromptBaseline(next)
        setPromptSource(localDraft?.trim() ? 'local_draft' : identityText ? 'remote_file' : 'file_missing')
        setPromptSourceHint(
          localDraft?.trim()
            ? '当前优先显示面板本地草稿；远端文件接口读取失败，已回退身份接口。'
            : identityText
              ? '远端文件接口读取失败，已回退使用身份接口内容。'
              : '未能从远端文件接口读取内容，当前使用默认占位文本。',
        )
        setPromptUpdatedAtText(null)
      }
    },
    [agent.id, agent.name, applyLoadedContent],
  )

  useEffect(() => {
    let cancelled = false
    setPromptLoading(true)
    setPendingFileSwitch(null)
    api
      .agentPersonaSource(agent.id)
      .then(async (p) => {
        if (cancelled) return
        setPersona(p)
        const startName = p.preferredFileName || 'IDENTITY.md'
        setSelectedFileName(startName)
        await loadFileFromGateway(startName, p, true)
      })
      .catch(() => {
        if (cancelled) return
        setPersona(null)
        setSelectedFileName('IDENTITY.md')
        const localDraft = savedPromptRef.current
        const placeholder =
          localDraft ||
          `未能从网关加载系统提示词。你可在此填写「${agent.name}」的角色说明（仅本地草稿，需通过网关 API 保存）。`
        setRemoteSnapshot('')
        setPromptText(placeholder)
        setPromptBaseline(placeholder)
        setPromptSource(localDraft?.trim() ? 'local_draft' : 'file_missing')
        setPromptSourceHint(
          localDraft?.trim()
            ? '未能加载远端 persona 来源信息，当前使用本地草稿。'
            : '未能加载远端 persona 来源信息，当前使用默认占位文本。',
        )
        setPromptUpdatedAtText(null)
      })
      .finally(() => {
        if (!cancelled) setPromptLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [agent.id, agent.name, loadFileFromGateway])

  const switchToFile = useCallback(
    async (fileName: string) => {
      if (!persona) return
      setPendingFileSwitch(null)
      setPromptLoading(true)
      try {
        await loadFileFromGateway(fileName, persona, fileName === (persona.preferredFileName || 'IDENTITY.md'))
        setSelectedFileName(fileName)
      } finally {
        setPromptLoading(false)
      }
    },
    [loadFileFromGateway, persona],
  )

  const handleFileSelect = useCallback(
    (name: string) => {
      if (name === selectedFileName) return
      if (promptDirty) {
        setPendingFileSwitch(name)
        return
      }
      void switchToFile(name)
    },
    [promptDirty, selectedFileName, switchToFile],
  )

  const handleRestoreLastRead = useCallback(() => {
    const useLocalOverlay =
      selectedFileName === preferredFileName &&
      Boolean(savedPromptRef.current?.trim()) &&
      promptSource === 'local_draft'
    if (useLocalOverlay) {
      setPromptText(remoteSnapshot)
      setPromptBaseline(remoteSnapshot)
      toast('已恢复到最近一次从远端读取的内容（已忽略本地草稿覆盖）', 'info')
      return
    }
    setPromptText(remoteSnapshot)
    setPromptBaseline(remoteSnapshot)
    toast('已恢复到最近一次读取版本', 'info')
  }, [preferredFileName, promptSource, remoteSnapshot, savedPrompt, selectedFileName])

  const handleApplyLocalDraft = useCallback(() => {
    if (!savedPrompt?.trim()) {
      toast('当前没有可应用的本地人设草稿', 'info')
      return
    }
    setPromptText(savedPrompt)
    setPromptBaseline(savedPrompt)
    setPromptSource('local_draft')
    setPromptSourceHint(`已从本地草稿覆盖编辑区；目标文件仍为 ${selectedFileName}，保存时将写入该远端路径。`)
    toast('已用本地草稿覆盖编辑区', 'success')
  }, [savedPrompt, selectedFileName])

  const handleCopyToLocalDraft = useCallback(() => {
    if (!onCopyPromptToLocalDraft) return
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    onCopyPromptToLocalDraft(agent.id, promptText)
  }, [agent.id, mutationBlocked, mutationBlockedText, onCopyPromptToLocalDraft, promptText])

  const handlePromptSave = useCallback(async () => {
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setPromptSaving(true)
    setPromptSaveError(null)
    const result = await onSavePrompt(agent.id, promptText, promptDraftCheck.summary, selectedFileName)
    if (result.ok) {
      setPromptSavedSummary(result.savedText || promptDraftCheck.summary)
      setPromptBaseline(promptText)
      const fileName = result.fileName || selectedFileName
      setSelectedFileName(fileName)
      if (result.savedMode === 'remote_file') {
        setRemoteSnapshot(promptText)
        setPromptSource('remote_file')
        setPromptSourceHint(`当前内容已写入远端文件 ${fileName}`)
        setPromptUpdatedAtText(new Date().toLocaleString('zh-CN'))
      } else if (result.savedMode === 'local_draft') {
        setPromptSource('local_draft')
        setPromptSourceHint(`远端写入失败，当前内容已回退保存为面板本地草稿；目标文件：${fileName}`)
      }
    } else {
      setPromptSaveError(result.error || '保存失败')
    }
    setPromptSaving(false)
  }, [
    agent.id,
    mutationBlocked,
    mutationBlockedText,
    onSavePrompt,
    promptDraftCheck.summary,
    promptText,
    selectedFileName,
  ])

  return (
    <TabsContent value="prompt" className="p-4 space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <Brain className="w-4 h-4 text-primary" />
        <p className="text-sm font-medium">人设工作台</p>
      </div>

      <AgentPersonaFileSelector
        fileNames={editableNames}
        fileMeta={persona?.files}
        value={selectedFileName}
        onChange={handleFileSelect}
        disabled={promptLoading || !persona}
      />

      {pendingFileSwitch ? (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] space-y-2">
          <p>
            将切换到 <span className="font-mono">{pendingFileSwitch}</span>，当前编辑区有未保存更改，切换后将丢弃。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="h-8 text-xs"
              onClick={() => void switchToFile(pendingFileSwitch)}
            >
              仍要切换
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPendingFileSwitch(null)}>
              取消
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2 flex-wrap">
        <Badge
          variant={
            promptSource === 'remote_file' ? 'success' : promptSource === 'local_draft' ? 'warning' : 'secondary'
          }
          className="text-[10px]"
        >
          {promptSource === 'remote_file'
            ? `远端文件：${selectedFileName}`
            : promptSource === 'local_draft'
              ? '当前显示：本地草稿'
              : `远端文件缺失：${selectedFileName}`}
        </Badge>
        {hasPromptDraft ? (
          <span className="text-[11px] text-muted-foreground">
            已存在面板本地人设草稿；仅在首选文件（{preferredFileName}）打开时会与远端内容合并显示。
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground">保存时优先写当前所选远端文件，失败则回退本地草稿。</span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          disabled={promptLoading || mutationBlocked || promptText === remoteSnapshot}
          onClick={handleRestoreLastRead}
        >
          <RotateCcw className="w-3.5 h-3.5 mr-1" />
          恢复到最近读取
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          disabled={promptLoading || mutationBlocked || !savedPrompt?.trim()}
          onClick={handleApplyLocalDraft}
        >
          从草稿覆盖编辑区
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          disabled={promptLoading || mutationBlocked || !onCopyPromptToLocalDraft}
          onClick={handleCopyToLocalDraft}
        >
          <Copy className="w-3.5 h-3.5 mr-1" />
          复制到本地草稿
        </Button>
      </div>

      <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
        保存策略：写入当前下拉框所选文件；Gateway 不支持写回时自动回退为面板本地草稿（按 Agent 维度一份草稿）。
      </div>

      {promptSourceHint ? (
        <div className="rounded-lg border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground space-y-1">
          <p>{promptSourceHint}</p>
          {promptUpdatedAtText ? <p>远端最近更新时间：{promptUpdatedAtText}</p> : null}
        </div>
      ) : null}

      {promptDirty ? (
        <AgentPersonaDiffPanel
          beforeLabel="保存前基准（上次确认版本）"
          afterLabel="当前编辑区"
          beforeText={promptBaseline}
          afterText={promptText}
        />
      ) : null}

      {promptLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          正在加载…
        </div>
      ) : (
        <textarea
          className="w-full min-h-[12rem] h-56 p-3 rounded-lg border bg-muted/30 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-primary/50"
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
        />
      )}

      <HighRiskActionButton
        className="w-full"
        size="sm"
        idleLabel={`保存到远端（${selectedFileName}）`}
        confirmLabel="确认保存"
        busyLabel="保存中…"
        riskLabel="远端优先"
        riskText={[
          `将优先把内容写入远端文件 ${selectedFileName}（Agent「${agent.name}」）。`,
          '若远端写入失败，将自动回退为面板本地人设草稿。',
          `变更摘要：${promptDraftCheck.summary}`,
          ...(promptDraftCheck.warnings.length > 0 ? [`注意事项：${promptDraftCheck.warnings.join('；')}`] : []),
        ].join('\n')}
        icon={<Edit className="w-3.5 h-3.5" />}
        loading={promptSaving}
        disabled={promptLoading || mutationBlocked}
        onConfirm={handlePromptSave}
      />
      <SaveStateNotice
        dirty={promptDirty}
        saving={promptSaving}
        error={promptSaveError}
        savedText={promptSavedSummary}
        dirtyText="当前存在未保存更改；保存时将写入所选远端人设文件，失败后回退本地草稿。"
        onRetry={() => void handlePromptSave()}
      />
      <SaveCheckPanel
        successText="人设文件可保存（远端优先）"
        warnings={promptDraftCheck.warnings}
        summary={promptDraftCheck.summary}
        className="rounded-lg border bg-muted/20 px-3 py-2 text-[11px] space-y-1"
      />
    </TabsContent>
  )
}
