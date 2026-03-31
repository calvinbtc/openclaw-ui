const REDACTED = '__OPENCLAW_REDACTED__'

export interface GatewayModelEntry {
  id: string
  name?: string
}

export interface ConfigProviderEntry {
  baseUrl?: string
  apiKey?: string
  api?: string
  models?: GatewayModelEntry[]
}

export interface ParsedConfig {
  models?: { providers?: Record<string, ConfigProviderEntry> }
  agents?: { defaults?: { model?: { primary?: string; fallbacks?: string[] } } }
}

export interface DisplayProvider {
  id: string
  name: string
  type: string
  apiBase: string
  apiKeyMasked: string
  apiKeyPlain: string | null
  apiKeyRedacted: boolean
  defaultModel: string
  models: string[]
  status: 'connected' | 'disconnected' | 'error'
  latency: number | null
  /** 保留字段：演示/Mock；真实页「测试连接」不填充伪造成功率 */
  successRate: number | null
  /** 最近一次「测试连接」时 models.list 返回的模型条数（非单供应商端到端探测） */
  gatewayModelListTotal: number | null
  isDefaultProvider: boolean
  isCustom?: boolean
}

export interface ProviderDraftCheck {
  errors: string[]
  warnings: string[]
  changes: string[]
  summary: string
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

export function formatRevealedKey(plain: string): string {
  if (plain.length <= 16) return plain
  return `${plain.slice(0, 8)}…${plain.slice(-4)}`
}

export function buildDisplayProviders(parsed: ParsedConfig | null): DisplayProvider[] {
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
      gatewayModelListTotal: null,
      isDefaultProvider: defaultProviderId === id && defaultProviderId !== '',
    }
  })
}

/** 兼容旧版本地草稿/导入 JSON 缺少新增字段 */
export function coerceDisplayProvider(p: DisplayProvider): DisplayProvider {
  return {
    ...p,
    gatewayModelListTotal: p.gatewayModelListTotal ?? null,
  }
}

export function createEmptyProvider(): DisplayProvider {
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
    gatewayModelListTotal: null,
    isDefaultProvider: false,
    isCustom: true,
  }
}

function normalizeModels(models: string[]): string[] {
  return Array.from(new Set(models.map((item) => item.trim()).filter(Boolean)))
}

export function finalizeProviderDraft(provider: DisplayProvider, modelsText: string): DisplayProvider {
  const models = normalizeModels(modelsText.split(','))
  const apiKeyPlain = provider.apiKeyPlain?.trim() ?? ''
  const hasRealKey = apiKeyPlain.length > 0
  return {
    ...provider,
    apiBase: provider.apiBase.trim(),
    defaultModel: provider.defaultModel.trim(),
    apiKeyPlain,
    models,
    apiKeyMasked: hasRealKey ? 'sk-****' : (provider.apiKeyRedacted ? 'sk-****' : '未配置'),
    status: hasRealKey || provider.apiKeyRedacted ? 'connected' : 'disconnected',
  }
}

export function inspectProviderDraft(previous: DisplayProvider | null, next: DisplayProvider): ProviderDraftCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const changes: string[] = []

  if (!next.name.trim()) errors.push('供应商名称不能为空')
  if (!next.apiBase.trim()) errors.push('API Base 不能为空')
  if (next.apiBase.trim()) {
    try {
      const parsed = new URL(next.apiBase)
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        errors.push('API Base 仅支持 http/https 地址')
      }
    } catch {
      errors.push('API Base 需为合法 URL')
    }
  }
  if (next.isDefaultProvider && !next.defaultModel.trim()) {
    warnings.push('已设为默认供应商，但默认模型仍为空')
  }
  if (next.defaultModel.trim() && next.models.length > 0 && !next.models.includes(next.defaultModel.trim())) {
    warnings.push('默认模型当前不在可用模型列表中')
  }
  if (next.apiKeyRedacted && !next.apiKeyPlain) {
    warnings.push('当前密钥仍是网关脱敏占位，保存草稿不会覆盖远端真实密钥')
  }

  if (!previous) {
    changes.push('新增 1 个供应商草稿')
  } else {
    if (previous.name !== next.name) changes.push(`名称改为“${next.name || '未命名供应商'}”`)
    if (previous.type !== next.type) changes.push(`供应商类型改为 ${next.type || '未设置'}`)
    if (previous.apiBase !== next.apiBase) changes.push(`API Base 改为 ${next.apiBase || '空值'}`)
    if (previous.defaultModel !== next.defaultModel) changes.push(`默认模型改为 ${next.defaultModel || '未设置'}`)
    if (previous.isDefaultProvider !== next.isDefaultProvider) {
      changes.push(next.isDefaultProvider ? '将其设为默认供应商' : '取消默认供应商标记')
    }
    const prevKeyState = previous.apiKeyPlain ? 'plain' : (previous.apiKeyRedacted ? 'redacted' : 'empty')
    const nextKeyState = next.apiKeyPlain ? 'plain' : (next.apiKeyRedacted ? 'redacted' : 'empty')
    if (prevKeyState !== nextKeyState || (prevKeyState === 'plain' && nextKeyState === 'plain' && previous.apiKeyPlain !== next.apiKeyPlain)) {
      if (nextKeyState === 'empty') changes.push('清空 API Key 草稿')
      else if (prevKeyState === 'empty') changes.push('补充 API Key 草稿')
      else changes.push('更新 API Key 草稿')
    }
    if (JSON.stringify(previous.models) !== JSON.stringify(next.models)) {
      changes.push(`调整可用模型列表（共 ${next.models.length} 项）`)
    }
  }

  if (changes.length === 0) changes.push('未检测到字段变化，将仅保持当前草稿状态')

  return {
    errors,
    warnings,
    changes,
    summary: changes.join('；'),
  }
}
