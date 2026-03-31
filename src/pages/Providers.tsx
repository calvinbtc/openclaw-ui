import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus, TestTube2, Pencil, Trash2, CheckCircle2, XCircle, AlertCircle,
  Globe, Key, BarChart3, Eye, EyeOff, Zap, Loader2, Download, Upload, RotateCcw, CloudUpload,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { DraftWorkspaceBanner } from '@/components/DraftWorkspaceBanner'
import { SaveCheckPanel } from '@/components/SaveCheckPanel'
import { SaveStateNotice } from '@/components/SaveStateNotice'
import {
  buildDisplayProviders,
  coerceDisplayProvider,
  createEmptyProvider,
  finalizeProviderDraft,
  formatRevealedKey,
  inspectProviderDraft,
  type DisplayProvider,
  type ParsedConfig,
} from '@/lib/providers-config'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import {
  configPayloadToMergeRoot,
  mergeDisplayProvidersIntoConfigRoot,
  stringifyConfigRoot,
  validateProvidersForGatewayPush,
} from '@/lib/providers-merge'
import { exportDraftWithFeedback, importDraftWithFeedback, resetDraftWithFeedback } from '@/lib/draft-workspace'
import { toast } from '@/lib/toast'
import { downloadDraftBackup } from '@/lib/local-draft'
import { useLocalDraftPersistence } from '@/hooks/useLocalDraftPersistence'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { useGatewayStore } from '@/stores/gateway'

const PROVIDERS_DRAFT_KEY = 'openclaw-ui-providers-draft'

const statusMap = {
  connected: { label: '已连接', icon: CheckCircle2, color: 'text-emerald-500' },
  disconnected: { label: '未连接', icon: XCircle, color: 'text-gray-400' },
  error: { label: '错误', icon: AlertCircle, color: 'text-rose-500' },
}


function ProviderCard({
  provider,
  onTest,
  onEdit,
  onDelete,
  testing,
  mutationBlocked,
}: {
  provider: DisplayProvider
  onTest: (provider: DisplayProvider) => void
  onEdit: (provider: DisplayProvider) => void
  onDelete: (provider: DisplayProvider) => void
  testing: boolean
  mutationBlocked: boolean
}) {
  const s = statusMap[provider.status]
  const [showKey, setShowKey] = useState(false)

  const keyDisplay = (() => {
    if (provider.status === 'disconnected') return provider.apiKeyMasked
    if (!showKey) return provider.apiKeyMasked
    if (provider.apiKeyRedacted) return '密钥已由网关脱敏（sk-****）'
    if (provider.apiKeyPlain) return formatRevealedKey(provider.apiKeyPlain)
    return provider.apiKeyMasked
  })()

  return (
    <Card className={cn(
      'hover:shadow-md transition-all',
      provider.status === 'connected' && 'border-emerald-500/20',
      provider.status === 'error' && 'border-rose-500/20',
    )}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className={cn(
              'w-10 h-10 rounded-lg flex items-center justify-center font-bold text-sm',
              provider.status === 'connected' ? 'bg-emerald-500/10 text-emerald-600' :
              provider.status === 'error' ? 'bg-rose-500/10 text-rose-500' :
              'bg-muted text-muted-foreground',
            )}>
              {provider.name.slice(0, 2)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold break-all">{provider.name}</h3>
                {provider.isDefaultProvider && (
                  <Badge className="text-[10px] px-1.5 py-0 h-5">默认供应商</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground break-all">{provider.type}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <s.icon className={cn('w-4 h-4', s.color)} />
            <span className={cn('text-xs font-medium', s.color)}>{s.label}</span>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs">
            <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground break-all">{provider.apiBase || '—'}</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Key className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground font-mono break-all">{keyDisplay}</span>
            {provider.status === 'connected' && (
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="text-muted-foreground hover:text-foreground shrink-0"
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              >
                {showKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Zap className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground">默认模型：</span>
            <Badge variant="secondary" className="text-[10px]">{provider.defaultModel}</Badge>
          </div>

          {provider.status === 'connected' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
              <div className="p-2 rounded bg-muted/50 text-center">
                <p className="text-[10px] text-muted-foreground">延迟</p>
                <p className="text-sm font-semibold">
                  {provider.latency != null ? `${provider.latency}ms` : '—'}
                </p>
              </div>
              <div
                className="p-2 rounded bg-muted/50 text-center"
                title="经 Gateway 的 models.list 返回条数；非单供应商直连探测"
              >
                <p className="text-[10px] text-muted-foreground">网关模型列表</p>
                <p className="text-sm font-semibold">
                  {provider.gatewayModelListTotal != null ? provider.gatewayModelListTotal : '—'}
                </p>
              </div>
            </div>
          )}

          <div>
            <p className="text-[11px] text-muted-foreground mb-1.5">可用模型</p>
            <div className="flex flex-wrap gap-1">
              {provider.models.map((m, i) => (
                <Badge key={`${provider.id}-${i}-${m}`} variant="outline" className="text-[10px] font-normal">{m}</Badge>
              ))}
            </div>
          </div>
        </div>

        <div className="flex gap-2 mt-4 pt-3 border-t flex-wrap">
          <Button variant="outline" size="sm" className="flex-1 min-w-[120px] text-xs" onClick={() => onTest(provider)} disabled={testing || mutationBlocked}>
            <TestTube2 className="w-3 h-3 mr-1" /> 测试连接
          </Button>
          <Button variant="outline" size="sm" className="flex-1 min-w-[120px] text-xs" onClick={() => onEdit(provider)}>
            <Pencil className="w-3 h-3 mr-1" /> 编辑
          </Button>
          <HighRiskActionButton
            variant="ghost"
            size="sm"
            className="text-destructive text-xs sm:w-auto px-2"
            idleLabel="删除"
            confirmLabel="确认删除"
            busyLabel="删除中…"
            riskLabel="草稿删除"
            riskText={`再次点击将删除供应商草稿「${provider.name}」。`}
            tone="danger"
            icon={<Trash2 className="w-3 h-3" />}
            disabled={mutationBlocked}
            onConfirm={() => onDelete(provider)}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function ProviderEditor({
  provider,
  onClose,
  onSave,
  mutationBlocked,
  mutationBlockedText,
}: {
  provider: DisplayProvider
  onClose: () => void
  onSave: (provider: DisplayProvider, summary: string) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}) {
  const [draft, setDraft] = useState<DisplayProvider>({ ...provider, models: [...provider.models] })
  const [modelsText, setModelsText] = useState(provider.models.join(', '))
  const [lastSavedSummary, setLastSavedSummary] = useState<string | null>(null)

  useEffect(() => {
    setDraft({ ...provider, models: [...provider.models] })
    setModelsText(provider.models.join(', '))
    setLastSavedSummary(null)
  }, [provider])

  const finalizedDraft = useMemo(
    () => finalizeProviderDraft(draft, modelsText),
    [draft, modelsText],
  )
  const draftCheck = useMemo(
    () => inspectProviderDraft(provider.isCustom ? null : provider, finalizedDraft),
    [finalizedDraft, provider],
  )
  const canSave = finalizedDraft.name.trim() && finalizedDraft.apiBase.trim() && draftCheck.errors.length === 0
  const isDirty = useMemo(
    () => JSON.stringify(finalizedDraft) !== JSON.stringify(provider),
    [finalizedDraft, provider],
  )

  useEffect(() => {
    if (isDirty && lastSavedSummary) setLastSavedSummary(null)
  }, [isDirty, lastSavedSummary])

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-lg bg-card border-l shadow-xl z-50 flex flex-col">
      <div className="flex items-center justify-between gap-3 p-4 border-b">
        <div className="min-w-0">
          <h2 className="font-bold truncate">{provider.isCustom ? '新增供应商' : `编辑 ${provider.name}`}</h2>
          <p className="text-xs text-muted-foreground">配置模型供应商连接参数与默认模型</p>
        </div>
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onClose}>关闭</Button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="space-y-1.5">
          <label className="text-sm font-medium">名称</label>
          <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none" value={draft.name} onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">供应商类型</label>
          <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none" value={draft.type} onChange={(e) => setDraft((prev) => ({ ...prev, type: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">API Base</label>
          <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none" value={draft.apiBase} onChange={(e) => setDraft((prev) => ({ ...prev, apiBase: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">API Key</label>
          <input
            className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none"
            value={draft.apiKeyPlain ?? ''}
            onChange={(e) => {
              const v = e.target.value
              setDraft((prev) => ({
                ...prev,
                apiKeyPlain: v,
                apiKeyRedacted: !v && prev.apiKeyRedacted,
                apiKeyMasked: v ? 'sk-****' : (prev.apiKeyRedacted && !v ? 'sk-****' : '未配置'),
                status: v || (!v && prev.apiKeyRedacted) ? 'connected' : 'disconnected',
              }))
            }}
            placeholder="输入密钥"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">默认模型</label>
          <input className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none" value={draft.defaultModel} onChange={(e) => setDraft((prev) => ({ ...prev, defaultModel: e.target.value }))} placeholder="如 openai/gpt-4.1" />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">可用模型</label>
          <textarea
            className="w-full p-3 rounded-md border bg-background text-sm outline-none resize-none"
            rows={4}
            value={modelsText}
            onChange={(e) => setModelsText(e.target.value)}
            placeholder="使用逗号分隔多个模型"
          />
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
          <div className="min-w-0">
            <p className="text-sm font-medium">设为默认供应商</p>
            <p className="text-[11px] text-muted-foreground">保存后会取消其它供应商的默认状态</p>
          </div>
          <button
            type="button"
            onClick={() => setDraft((prev) => ({ ...prev, isDefaultProvider: !prev.isDefaultProvider }))}
            className={cn(
              'w-10 h-[22px] rounded-full flex items-center transition-colors shrink-0',
              draft.isDefaultProvider ? 'bg-primary justify-end' : 'bg-muted justify-start',
            )}
          >
            <div className="w-[18px] h-[18px] rounded-full bg-white shadow mx-0.5" />
          </button>
        </div>
        <SaveCheckPanel
          successText="基础字段校验通过"
          errors={draftCheck.errors}
          warnings={draftCheck.warnings}
          currentLimit={mutationBlocked ? mutationBlockedText : null}
          summary={draftCheck.summary}
        />
        <SaveStateNotice
          dirty={isDirty}
          savedText={lastSavedSummary ? `本地草稿已更新：${lastSavedSummary}` : null}
          dirtyText="当前供应商有未保存更改，只有点击「保存供应商」才会写入面板本地草稿；写入 OpenClaw 请在列表页使用「提交到 Gateway」。"
        />
      </div>
      <div className="p-4 border-t">
        <HighRiskActionButton
          className="w-full"
          idleLabel="保存供应商"
          confirmLabel="确认保存"
          busyLabel="保存中…"
          riskText={[
            provider.isCustom ? '将新增一份新的供应商本地草稿。' : `将覆盖供应商「${provider.name}」的当前本地草稿。`,
            `变更摘要：${draftCheck.summary}`,
            ...(draftCheck.warnings.length > 0 ? [`注意事项：${draftCheck.warnings.join('；')}`] : []),
          ].join('\n')}
          disabled={!canSave || mutationBlocked}
          icon={<Zap className="w-4 h-4" />}
          onConfirm={() => {
            if (mutationBlocked) {
              toast(mutationBlockedText, 'error')
              return
            }
            if (draftCheck.errors.length > 0) {
              toast(draftCheck.errors.join('；'), 'error')
              return
            }
            onSave(finalizedDraft, draftCheck.summary)
            setLastSavedSummary(draftCheck.summary)
          }}
        />
      </div>
    </div>
  )
}

export default function Providers() {
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const refreshGateway = useGatewayStore((s) => s.refresh)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modelsList, setModelsList] = useState<{ id: string }[]>([])
  const [configParsed, setConfigParsed] = useState<ParsedConfig | null>(null)
  const [providers, setProviders] = useState<DisplayProvider[]>([])
  const [editingProvider, setEditingProvider] = useState<DisplayProvider | null>(null)
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null)
  const [lastDraftChangeSummary, setLastDraftChangeSummary] = useState<string | null>(null)
  const [pushLoading, setPushLoading] = useState(false)
  const mutationsBlocked = readOnly || !allowMutations
  const mutationBlockedText = readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作'

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const [mRes, cRes] = await Promise.all([api.models(), api.config()])
        if (cancelled) return
        setModelsList(mRes.data?.models ?? [])
        setConfigParsed(cRes.data?.parsed ?? null)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : '加载失败')
          setModelsList([])
          setConfigParsed(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const displayProviders = useMemo(
    () => buildDisplayProviders(configParsed),
    [configParsed],
  )

  const hasLocalDraftRaw = useMemo(
    () => JSON.stringify(providers) !== JSON.stringify(displayProviders),
    [providers, displayProviders],
  )

  const handleHydrateProviders = useCallback((next: DisplayProvider[]) => {
    setProviders(next.map(coerceDisplayProvider))
  }, [])

  const { draftHydrated } = useLocalDraftPersistence({
    storageKey: PROVIDERS_DRAFT_KEY,
    value: providers,
    hasDraft: hasLocalDraftRaw,
    fallbackValue: displayProviders,
    onHydrate: handleHydrateProviders,
  })

  const hasLocalDraft = draftHydrated && hasLocalDraftRaw

  useEffect(() => {
    if (!draftHydrated) return
    if (!hasLocalDraft) {
      setProviders(displayProviders)
    }
  }, [displayProviders, draftHydrated, hasLocalDraft])

  const handleTestProvider = async (provider: DisplayProvider) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setTestingProviderId(provider.id)
    try {
      if (!provider.apiBase.trim()) throw new Error('请先填写 API Base')
      if (!provider.apiKeyPlain && !provider.apiKeyRedacted) throw new Error('请先填写 API Key')
      const t0 = performance.now()
      const mRes = (await api.models()) as {
        ok?: boolean
        data?: { models?: { id?: string }[] }
        error?: string
      }
      const rttMs = Math.round(performance.now() - t0)
      if (mRes.ok === false) throw new Error(mRes.error || 'Gateway 返回失败')
      const list = mRes.data?.models ?? []
      const total = list.length
      setProviders((prev) => prev.map((item) => (
        item.id === provider.id
          ? {
              ...item,
              status: 'connected',
              latency: rttMs,
              successRate: null,
              gatewayModelListTotal: total,
            }
          : item
      )))
      toast(
        `${provider.name}：Gateway models.list 成功（${rttMs}ms，${total} 条模型；非单卡端到端）`,
        'success',
      )
    } catch (e) {
      setProviders((prev) => prev.map((item) => (
        item.id === provider.id
          ? { ...item, status: 'error', latency: null, successRate: null, gatewayModelListTotal: null }
          : item
      )))
      toast(e instanceof Error ? e.message : '连接测试失败', 'error')
    } finally {
      setTestingProviderId(null)
    }
  }

  const handleSaveProvider = (provider: DisplayProvider, summary: string) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setProviders((prev) => {
      const next = prev.some((item) => item.id === provider.id)
        ? prev.map((item) => (item.id === provider.id ? provider : item))
        : [...prev, provider]
      return next.map((item) => ({
        ...item,
        isDefaultProvider: provider.isDefaultProvider ? item.id === provider.id : item.isDefaultProvider,
      }))
    })
    setLastDraftChangeSummary(summary)
    setEditingProvider(null)
    toast(`已保存 ${provider.name} 草稿：${summary}`, 'success')
  }

  const handleDeleteProvider = (provider: DisplayProvider) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setProviders((prev) => prev.filter((item) => item.id !== provider.id))
    setLastDraftChangeSummary(`删除供应商草稿：${provider.name}`)
    toast(`已删除 ${provider.name}`, 'success')
  }

  const connectedCount = providers.filter((p) => p.status === 'connected').length
  const disconnectedCount = providers.filter((p) => p.status === 'disconnected').length
  const totalModelsFromApi = modelsList.length

  const handleExportDraft = () => {
    exportDraftWithFeedback('openclaw-providers-draft', {
      exportedAt: new Date().toISOString(),
      providers,
    }, '供应商草稿已导出')
  }

  const handleImportDraft = async () => {
    await importDraftWithFeedback<{ providers?: DisplayProvider[] }, DisplayProvider[]>({
      blocked: mutationsBlocked,
      blockedMessage: mutationBlockedText,
      parse: (payload) => {
        if (!Array.isArray(payload.providers)) throw new Error('草稿文件格式不正确')
        return payload.providers
      },
      apply: (nextProviders) => {
        setProviders(nextProviders.map(coerceDisplayProvider))
      },
      onImported: (nextProviders) => {
        setLastDraftChangeSummary(`导入 ${nextProviders.length} 个供应商草稿`)
      },
      successMessage: '供应商草稿已导入',
    })
  }

  const handleResetDraft = () => {
    resetDraftWithFeedback({
      blocked: mutationsBlocked,
      blockedMessage: mutationBlockedText,
      storageKey: PROVIDERS_DRAFT_KEY,
      reset: () => {
        setProviders(displayProviders)
      },
      onReset: () => {
        setLastDraftChangeSummary(null)
      },
    })
  }

  const handlePushToGateway = useCallback(async () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const validationErrors = validateProvidersForGatewayPush(providers)
    if (validationErrors.length > 0) {
      toast(validationErrors.join('；'), 'error')
      return
    }
    setPushLoading(true)
    try {
      const cRes = await api.config() as { ok?: boolean; data?: { raw?: string; parsed?: ParsedConfig }; error?: string }
      if (!cRes.ok) throw new Error(cRes.error || '拉取配置失败')
      const root = configPayloadToMergeRoot(cRes.data ?? {})
      const merged = mergeDisplayProvidersIntoConfigRoot(root, providers)
      const raw = stringifyConfigRoot(merged)
      const setRes = (await api.configSet(raw)) as { ok?: boolean; error?: string }
      if (!setRes.ok) throw new Error(setRes.error || 'config.set 失败')
      const [mRes, cRes2] = await Promise.all([api.models(), api.config()])
      setModelsList((mRes as { data?: { models?: { id: string }[] } }).data?.models ?? [])
      const parsed = (cRes2 as { data?: { parsed?: ParsedConfig } }).data?.parsed ?? null
      setConfigParsed(parsed)
      setProviders(buildDisplayProviders(parsed))
      setLastDraftChangeSummary('供应商配置已提交到 Gateway')
      void refreshGateway()
      toast('已写入 Gateway 并刷新本地列表', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '提交失败', 'error')
    } finally {
      setPushLoading(false)
    }
  }, [mutationsBlocked, mutationBlockedText, providers, refreshGateway])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">供应商管理</h1>
          <p className="text-sm text-muted-foreground mt-1">管理 AI 模型供应商，支持多供应商无感切换</p>
        </div>
        <Button size="sm" className="w-full sm:w-auto" disabled={loading || mutationsBlocked} onClick={() => setEditingProvider(createEmptyProvider())}>
          <Plus className="w-4 h-4 mr-2" /> 添加供应商
        </Button>
      </div>

      <PanelAuditStrip
        scope="config"
        label="与 config.set / config.apply 相关的成功或失败摘要；关闭后仍可在协作页事件流中查看后续推送。"
      />

      <DraftWorkspaceBanner
        title="供应商页状态"
        badges={[
          { label: '远端读取', tone: 'runtime' },
          { label: '本地草稿', tone: 'draft' },
          { label: '可提交 Gateway', tone: 'mixed' },
        ]}
        description={
          <>
            编辑先落在本地草稿；使用下方「提交到 Gateway」将合并写入 OpenClaw 配置。未填写新密钥时保留网关侧已有密钥（脱敏展示不会覆盖为占位符）。
            「测试连接」会实测一次 Gateway 的 models.list 往返耗时与条目数，不代表单供应商 API 直连成功率。
            {hasLocalDraft ? ' 当前存在未提交的本地变更。' : ' 当前列表与网关快照一致（或已恢复）。'}
          </>
        }
        hasLocalDraft={hasLocalDraft}
        currentLimit={mutationsBlocked ? mutationBlockedText : null}
        lastChange={lastDraftChangeSummary}
        importDisabled={mutationsBlocked}
        onImport={() => void handleImportDraft()}
        onExport={handleExportDraft}
        onReset={handleResetDraft}
        resetRiskMeta="本地修改会被放弃"
        resetRiskText="再次点击将丢弃当前供应商本地草稿，并恢复为 Gateway 返回的数据。"
      />

      <div className="flex flex-wrap items-center gap-2">
        <HighRiskActionButton
          variant="default"
          size="sm"
          idleLabel="提交到 Gateway"
          confirmLabel="确认写入"
          busyLabel="写入中…"
          riskLabel="配置写回"
          riskMeta="合并 models.providers"
          riskText={[
            '将把当前列表中的供应商合并进 Gateway 配置（config.set）。',
            hasLocalDraft ? '包含尚未在远端生效的本地草稿变更。' : '当前与网关一致时仍会重写整段 providers 块。',
            '若仅使用网关脱敏密钥且未清空密钥框，将保留远端真实 API Key。',
          ].join('\n')}
          disabled={loading || mutationsBlocked || providers.length === 0}
          loading={pushLoading}
          icon={<CloudUpload className="w-4 h-4" />}
          onConfirm={() => void handlePushToGateway()}
        />
        <span className="text-[11px] text-muted-foreground">
          无本地变更时也可用于强制对齐网关；请确认列表无误后再提交。
        </span>
      </div>

      {error && (
        <Card className="border-rose-500/30 bg-rose-500/5">
          <CardContent className="p-4 flex items-center gap-2 text-sm text-rose-600">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </CardContent>
        </Card>
      )}

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
              {loading ? <Loader2 className="w-5 h-5 text-emerald-500 animate-spin" /> : <CheckCircle2 className="w-5 h-5 text-emerald-500" />}
            </div>
            <div>
              <p className="text-2xl font-bold">{loading ? '—' : connectedCount}</p>
              <p className="text-xs text-muted-foreground">已连接</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-gray-500/10 flex items-center justify-center">
              {loading ? <Loader2 className="w-5 h-5 text-gray-400 animate-spin" /> : <XCircle className="w-5 h-5 text-gray-400" />}
            </div>
            <div>
              <p className="text-2xl font-bold">{loading ? '—' : disconnectedCount}</p>
              <p className="text-xs text-muted-foreground">未连接</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center">
              {loading ? <Loader2 className="w-5 h-5 text-violet-500 animate-spin" /> : <BarChart3 className="w-5 h-5 text-violet-500" />}
            </div>
            <div>
              <p className="text-2xl font-bold">{loading ? '—' : totalModelsFromApi}</p>
              <p className="text-xs text-muted-foreground">可用模型总数</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Provider grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="overflow-hidden">
              <CardContent className="p-5 space-y-4 animate-pulse">
                <div className="flex justify-between">
                  <div className="flex gap-3">
                    <div className="w-10 h-10 rounded-lg bg-muted" />
                    <div className="space-y-2">
                      <div className="h-4 w-28 bg-muted rounded" />
                      <div className="h-3 w-20 bg-muted rounded" />
                    </div>
                  </div>
                  <div className="h-4 w-14 bg-muted rounded" />
                </div>
                <div className="space-y-2">
                  <div className="h-3 w-full bg-muted rounded" />
                  <div className="h-3 w-2/3 bg-muted rounded" />
                </div>
                <div className="flex flex-wrap gap-1">
                  <div className="h-5 w-16 bg-muted rounded-full" />
                  <div className="h-5 w-20 bg-muted rounded-full" />
                  <div className="h-5 w-14 bg-muted rounded-full" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {providers.map((p) => (
            <ProviderCard
              key={p.id}
              provider={p}
              onTest={handleTestProvider}
              onEdit={setEditingProvider}
              onDelete={handleDeleteProvider}
              testing={testingProviderId === p.id}
              mutationBlocked={mutationsBlocked}
            />
          ))}
        </div>
      )}

      {editingProvider && (
        <>
          <div className="fixed inset-0 bg-black/30 z-40" onClick={() => setEditingProvider(null)} />
          <ProviderEditor
            provider={editingProvider}
            onClose={() => setEditingProvider(null)}
            onSave={handleSaveProvider}
            mutationBlocked={mutationsBlocked}
            mutationBlockedText={mutationBlockedText}
          />
        </>
      )}
    </div>
  )
}
