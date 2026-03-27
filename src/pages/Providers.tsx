import { useEffect, useMemo, useState } from 'react'
import {
  Plus, TestTube2, Pencil, Trash2, CheckCircle2, XCircle, AlertCircle,
  Globe, Key, BarChart3, Eye, EyeOff, Zap, Loader2,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'

const REDACTED = '__OPENCLAW_REDACTED__'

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

function ProviderCard({ provider }: { provider: DisplayProvider }) {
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
          <Button variant="outline" size="sm" className="flex-1 text-xs">
            <TestTube2 className="w-3 h-3 mr-1" /> 测试连接
          </Button>
          <Button variant="outline" size="sm" className="flex-1 text-xs">
            <Pencil className="w-3 h-3 mr-1" /> 编辑
          </Button>
          <Button variant="ghost" size="sm" className="text-destructive text-xs">
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export default function Providers() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modelsList, setModelsList] = useState<{ id: string }[]>([])
  const [configParsed, setConfigParsed] = useState<ParsedConfig | null>(null)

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

  const connectedCount = displayProviders.filter((p) => p.status === 'connected').length
  const disconnectedCount = displayProviders.filter((p) => p.status === 'disconnected').length
  const totalModelsFromApi = modelsList.length

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">供应商管理</h1>
          <p className="text-sm text-muted-foreground mt-1">管理 AI 模型供应商，支持多供应商无感切换</p>
        </div>
        <Button size="sm" disabled={loading}>
          <Plus className="w-4 h-4 mr-2" /> 添加供应商
        </Button>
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
          {displayProviders.map((p) => (
            <ProviderCard key={p.id} provider={p} />
          ))}
        </div>
      )}
    </div>
  )
}
