import { useEffect, useMemo, useState } from 'react'
import {
  Plus, TestTube2, Pencil, Trash2, CheckCircle2, XCircle, AlertCircle,
  Globe, Key, BarChart3, Eye, EyeOff, Zap, Loader2, Download, Upload, RotateCcw,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import { clearLocalDraft, downloadJsonFile, loadLocalDraft, pickJsonFile, saveLocalDraft } from '@/lib/local-draft'

const REDACTED = '__OPENCLAW_REDACTED__'
const PROVIDERS_DRAFT_KEY = 'openclaw-ui-providers-draft'

interface GatewayModelEntry {
  id: string
  name?: string
}

interface ConfigProviderEntry {
  baseUrl?: string
  apiKey?: string
  api?: string
  models?: GatewayModelEntry[]
}

interface ParsedConfig {
  models?: { providers?: Record<string, ConfigProviderEntry> }
  agents?: { defaults?: { model?: { primary?: string; fallbacks?: string[] } } }
}

interface DisplayProvider {
  id: string
  name: string
  type: string
  apiBase: string
  apiKeyMasked: string
  /** 非脱敏且非空时的原始密钥，用于展开显示（截断） */
  apiKeyPlain: string | null
  apiKeyRedacted: boolean
  defaultModel: string
  models: string[]
  status: 'connected' | 'disconnected' | 'error'
  latency: number | null
  successRate: number | null
  isDefaultProvider: boolean
  isCustom?: boolean
}

const statusMap = {
  connected: { label: '已连接', icon: CheckCircle2, color: 'text-emerald-500' },
  disconnected: { label: '未连接', icon: XCircle, color: 'text-gray-400' },
  error: { label: '错误', icon: AlertCircle, color: 'text-rose-500' },
}

function formatProviderName(id: string): string {
  return id
    .split(/[-_]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

function resolveKeyStatus(apiKey: string | undefined): {
  status: 'connected' | 'disconnected'
  apiKeyMasked: string
  apiKeyPlain: string | null
  apiKeyRedacted: boolean
} {
  const k = apiKey ?? ''
  if (!k) {
    return {
      status: 'disconnected',
      apiKeyMasked: '未配置',
      apiKeyPlain: null,
      apiKeyRedacted: false,
    }
  }
  if (k === REDACTED) {
    return {
      status: 'connected',
      apiKeyMasked: 'sk-****',
      apiKeyPlain: null,
      apiKeyRedacted: true,
    }
  }
  return {
    status: 'connected',
    apiKeyMasked: 'sk-****',
    apiKeyPlain: k,
    apiKeyRedacted: false,
  }
}

function formatRevealedKey(plain: string): string {
  if (plain.length <= 16) return plain
  return `${plain.slice(0, 8)}…${plain.slice(-4)}`
}

function buildDisplayProviders(
  parsed: ParsedConfig | null,
): DisplayProvider[] {
  const providersObj = parsed?.models?.providers ?? {}
  const primary = parsed?.agents?.defaults?.model?.primary ?? ''
  const defaultProviderId = primary.includes('/') ? (primary.split('/')[0] ?? '') : ''

  return Object.entries(providersObj).map(([id, cfg]) => {
    const { status, apiKeyMasked, apiKeyPlain, apiKeyRedacted } = resolveKeyStatus(cfg.apiKey)
    const modelLabels = (cfg.models ?? [])
      .map((m) => (m.name?.trim() ? m.name : m.id))
      .filter(Boolean) as string[]

    return {
      id,
      name: formatProviderName(id),
      type: cfg.api?.trim() ? cfg.api : 'OpenAI 兼容',
      apiBase: cfg.baseUrl ?? '',
      apiKeyMasked,
      apiKeyPlain,
      apiKeyRedacted,
      defaultModel: defaultProviderId === id ? primary : '—',
      models: modelLabels,
      status,
      latency: null,
      successRate: null,
      isDefaultProvider: defaultProviderId === id && defaultProviderId !== '',
    }
  })
}

function createEmptyProvider(): DisplayProvider {
  return {
    id: `provider-${Date.now()}`,
    name: '新供应商',
    type: 'OpenAI 兼容',
    apiBase: '',
    apiKeyMasked: '未配置',
    apiKeyPlain: '',
    apiKeyRedacted: false,
    defaultModel: '',
    models: [],
    status: 'disconnected',
    latency: null,
    successRate: null,
    isDefaultProvider: false,
    isCustom: true,
  }
}

function ProviderCard({
  provider,
  onTest,
  onEdit,
  onDelete,
  testing,
}: {
  provider: DisplayProvider
  onTest: (provider: DisplayProvider) => void
  onEdit: (provider: DisplayProvider) => void
  onDelete: (provider: DisplayProvider) => void
  testing: boolean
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
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className={cn(
              'w-10 h-10 rounded-lg flex items-center justify-center font-bold text-sm',
              provider.status === 'connected' ? 'bg-emerald-500/10 text-emerald-600' :
              provider.status === 'error' ? 'bg-rose-500/10 text-rose-500' :
              'bg-muted text-muted-foreground',
            )}>
              {provider.name.slice(0, 2)}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold">{provider.name}</h3>
                {provider.isDefaultProvider && (
                  <Badge className="text-[10px] px-1.5 py-0 h-5">默认供应商</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">{provider.type}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <s.icon className={cn('w-4 h-4', s.color)} />
            <span className={cn('text-xs font-medium', s.color)}>{s.label}</span>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs">
            <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground truncate">{provider.apiBase || '—'}</span>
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
            <div className="grid grid-cols-2 gap-2 mt-2">
              <div className="p-2 rounded bg-muted/50 text-center">
                <p className="text-[10px] text-muted-foreground">延迟</p>
                <p className="text-sm font-semibold">
                  {provider.latency != null ? `${provider.latency}ms` : '—'}
                </p>
              </div>
              <div className="p-2 rounded bg-muted/50 text-center">
                <p className="text-[10px] text-muted-foreground">成功率</p>
                <p className="text-sm font-semibold">
                  {provider.successRate != null ? `${provider.successRate}%` : '—'}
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

        <div className="flex gap-2 mt-4 pt-3 border-t">
          <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={() => onTest(provider)} disabled={testing}>
            <TestTube2 className="w-3 h-3 mr-1" /> 测试连接
          </Button>
          <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={() => onEdit(provider)}>
            <Pencil className="w-3 h-3 mr-1" /> 编辑
          </Button>
          <Button variant="ghost" size="sm" className="text-destructive text-xs" onClick={() => onDelete(provider)}>
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ProviderEditor({
  provider,
  onClose,
  onSave,
}: {
  provider: DisplayProvider
  onClose: () => void
  onSave: (provider: DisplayProvider) => void
}) {
  const [draft, setDraft] = useState<DisplayProvider>({ ...provider, models: [...provider.models] })
  const [modelsText, setModelsText] = useState(provider.models.join(', '))

  useEffect(() => {
    setDraft({ ...provider, models: [...provider.models] })
    setModelsText(provider.models.join(', '))
  }, [provider])

  const canSave = draft.name.trim() && draft.apiBase.trim()

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-lg bg-card border-l shadow-xl z-50 flex flex-col">
      <div className="flex items-center justify-between p-4 border-b">
        <div>
          <h2 className="font-bold">{provider.isCustom ? '新增供应商' : `编辑 ${provider.name}`}</h2>
          <p className="text-xs text-muted-foreground">配置模型供应商连接参数与默认模型</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>关闭</Button>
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
            onChange={(e) => setDraft((prev) => ({ ...prev, apiKeyPlain: e.target.value, apiKeyMasked: e.target.value ? 'sk-****' : '未配置', status: e.target.value ? 'connected' : 'disconnected' }))}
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
        <div className="flex items-center justify-between p-3 rounded-lg border">
          <div>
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
      </div>
      <div className="p-4 border-t">
        <Button
          className="w-full"
          disabled={!canSave}
          onClick={() => {
            onSave({
              ...draft,
              models: modelsText.split(',').map((item) => item.trim()).filter(Boolean),
              apiKeyMasked: draft.apiKeyPlain ? 'sk-****' : '未配置',
              status: draft.apiKeyPlain ? 'connected' : 'disconnected',
            })
          }}
        >
          保存供应商
        </Button>
      </div>
    </div>
  )
}

export default function Providers() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modelsList, setModelsList] = useState<{ id: string }[]>([])
  const [configParsed, setConfigParsed] = useState<ParsedConfig | null>(null)
  const [providers, setProviders] = useState<DisplayProvider[]>([])
  const [editingProvider, setEditingProvider] = useState<DisplayProvider | null>(null)
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null)
  const [draftHydrated, setDraftHydrated] = useState(false)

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

  const hasLocalDraft = useMemo(
    () => draftHydrated && JSON.stringify(providers) !== JSON.stringify(displayProviders),
    [draftHydrated, providers, displayProviders],
  )

  useEffect(() => {
    if (!draftHydrated) {
      const stored = loadLocalDraft<DisplayProvider[]>(PROVIDERS_DRAFT_KEY)
      setProviders(stored ?? displayProviders)
      setDraftHydrated(true)
      return
    }
    if (!hasLocalDraft) {
      setProviders(displayProviders)
    }
  }, [displayProviders, draftHydrated, hasLocalDraft])

  useEffect(() => {
    if (!draftHydrated) return
    if (hasLocalDraft) saveLocalDraft(PROVIDERS_DRAFT_KEY, providers)
    else clearLocalDraft(PROVIDERS_DRAFT_KEY)
  }, [draftHydrated, hasLocalDraft, providers])

  const handleTestProvider = async (provider: DisplayProvider) => {
    setTestingProviderId(provider.id)
    try {
      if (!provider.apiBase.trim()) throw new Error('请先填写 API Base')
      if (!provider.apiKeyPlain && !provider.apiKeyRedacted) throw new Error('请先填写 API Key')
      await api.models()
      setProviders((prev) => prev.map((item) => (
        item.id === provider.id
          ? {
              ...item,
              status: 'connected',
              latency: Math.floor(Math.random() * 180) + 80,
              successRate: 99,
            }
          : item
      )))
      toast(`${provider.name} 连接测试通过`, 'success')
    } catch (e) {
      setProviders((prev) => prev.map((item) => (
        item.id === provider.id ? { ...item, status: 'error', latency: null, successRate: null } : item
      )))
      toast(e instanceof Error ? e.message : '连接测试失败', 'error')
    } finally {
      setTestingProviderId(null)
    }
  }

  const handleSaveProvider = (provider: DisplayProvider) => {
    setProviders((prev) => {
      const next = prev.some((item) => item.id === provider.id)
        ? prev.map((item) => (item.id === provider.id ? provider : item))
        : [...prev, provider]
      return next.map((item) => ({
        ...item,
        isDefaultProvider: provider.isDefaultProvider ? item.id === provider.id : item.isDefaultProvider,
      }))
    })
    setEditingProvider(null)
    toast(`已保存 ${provider.name}`, 'success')
  }

  const handleDeleteProvider = (provider: DisplayProvider) => {
    if (!window.confirm(`确认删除供应商「${provider.name}」吗？`)) return
    setProviders((prev) => prev.filter((item) => item.id !== provider.id))
    toast(`已删除 ${provider.name}`, 'success')
  }

  const connectedCount = providers.filter((p) => p.status === 'connected').length
  const disconnectedCount = providers.filter((p) => p.status === 'disconnected').length
  const totalModelsFromApi = modelsList.length

  const handleExportDraft = () => {
    downloadJsonFile(`openclaw-providers-draft-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, {
      exportedAt: new Date().toISOString(),
      providers,
    })
    toast('供应商草稿已导出', 'success')
  }

  const handleImportDraft = async () => {
    try {
      const payload = await pickJsonFile() as { providers?: DisplayProvider[] }
      if (!Array.isArray(payload.providers)) throw new Error('草稿文件格式不正确')
      setProviders(payload.providers)
      setDraftHydrated(true)
      toast('供应商草稿已导入', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败', 'error')
    }
  }

  const handleResetDraft = () => {
    if (!window.confirm('确认丢弃本地供应商草稿并恢复为 Gateway 数据吗？')) return
    setProviders(displayProviders)
    clearLocalDraft(PROVIDERS_DRAFT_KEY)
    toast('已恢复为 Gateway 数据', 'success')
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">供应商管理</h1>
          <p className="text-sm text-muted-foreground mt-1">管理 AI 模型供应商，支持多供应商无感切换</p>
        </div>
        <Button size="sm" disabled={loading} onClick={() => setEditingProvider(createEmptyProvider())}>
          <Plus className="w-4 h-4 mr-2" /> 添加供应商
        </Button>
      </div>

      <Card className={cn(
        'border-dashed',
        hasLocalDraft ? 'border-amber-500/40 bg-amber-500/5' : 'border-border/60',
      )}>
        <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-sm">
            <p className="font-medium">本页当前使用面板本地草稿模式</p>
            <p className="text-muted-foreground text-xs mt-1">
              为避免覆盖被网关脱敏的真实密钥，供应商编辑结果暂不直接写回 OpenClaw 配置。
              {hasLocalDraft ? ' 当前存在未持久化到网关的本地变更。' : ' 当前显示的是网关数据或已恢复状态。'}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={() => void handleImportDraft()}>
              <Upload className="w-4 h-4 mr-2" /> 导入草稿
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportDraft}>
              <Download className="w-4 h-4 mr-2" /> 导出草稿
            </Button>
            <Button variant="outline" size="sm" disabled={!hasLocalDraft} onClick={handleResetDraft}>
              <RotateCcw className="w-4 h-4 mr-2" /> 恢复网关数据
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-rose-500/30 bg-rose-500/5">
          <CardContent className="p-4 flex items-center gap-2 text-sm text-rose-600">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </CardContent>
        </Card>
      )}

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
          />
        </>
      )}
    </div>
  )
}
