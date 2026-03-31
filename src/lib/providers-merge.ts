import type { ConfigProviderEntry, DisplayProvider } from '@/lib/providers-config'
import { configPayloadToMergeRoot, deepClone } from '@/lib/config-merge-root'

export { configPayloadToMergeRoot, stringifyConfigRoot } from '@/lib/config-merge-root'

function displayToConfigEntry(p: DisplayProvider, previous: ConfigProviderEntry | undefined): ConfigProviderEntry {
  const plain = p.apiKeyPlain?.trim() ?? ''
  let apiKey: string | undefined
  if (plain.length > 0) {
    apiKey = plain
  } else if (p.apiKeyRedacted) {
    apiKey = previous?.apiKey
  } else {
    apiKey = ''
  }

  const models = p.models.map((m) => {
    const id = m.trim()
    return { id, name: id }
  })

  const entry: ConfigProviderEntry = {
    baseUrl: p.apiBase.trim() || undefined,
    models,
  }

  const apiType = p.type.trim()
  if (apiType && apiType !== 'OpenAI 兼容') {
    entry.api = apiType
  }

  if (apiKey !== undefined) {
    entry.apiKey = apiKey
  }

  return entry
}

function resolvePrimaryModel(defaultProv: DisplayProvider | undefined): string | undefined {
  if (!defaultProv?.isDefaultProvider) return undefined
  const dm = defaultProv.defaultModel.trim()
  if (!dm) return undefined
  if (dm.includes('/')) return dm
  return `${defaultProv.id}/${dm}`
}

/**
 * 将当前面板上的供应商列表合并进完整配置根对象，并写回 models.providers 与默认模型 primary。
 */
export function mergeDisplayProvidersIntoConfigRoot(
  root: Record<string, unknown>,
  displayProviders: DisplayProvider[],
): Record<string, unknown> {
  const next = deepClone(root)
  const models = (next.models as Record<string, unknown> | undefined) ?? {}
  const prevProviders = (models.providers as Record<string, ConfigProviderEntry> | undefined) ?? {}

  const nextProviders: Record<string, ConfigProviderEntry> = {}
  for (const p of displayProviders) {
    nextProviders[p.id] = displayToConfigEntry(p, prevProviders[p.id])
  }

  next.models = { ...models, providers: nextProviders }

  const primary = resolvePrimaryModel(displayProviders.find((x) => x.isDefaultProvider))
  if (primary) {
    const agents = (next.agents as Record<string, unknown> | undefined) ?? {}
    const defs = (agents.defaults as Record<string, unknown> | undefined) ?? {}
    const model = (defs.model as Record<string, unknown> | undefined) ?? {}
    next.agents = {
      ...agents,
      defaults: {
        ...defs,
        model: {
          ...model,
          primary,
        },
      },
    }
  }

  return next
}

export function validateProvidersForGatewayPush(providers: DisplayProvider[]): string[] {
  const errors: string[] = []
  for (const p of providers) {
    if (!p.name.trim()) errors.push(`供应商「${p.id}」名称不能为空`)
    if (!p.apiBase.trim()) errors.push(`供应商「${p.name || p.id}」缺少 API Base`)
    else {
      try {
        const u = new URL(p.apiBase.trim())
        if (!['http:', 'https:'].includes(u.protocol)) {
          errors.push(`供应商「${p.name || p.id}」的 API Base 仅支持 http/https`)
        }
      } catch {
        errors.push(`供应商「${p.name || p.id}」的 API Base 不是合法 URL`)
      }
    }
    const hasKey = Boolean(p.apiKeyPlain?.trim()) || p.apiKeyRedacted
    if (!hasKey) {
      errors.push(`供应商「${p.name || p.id}」未配置 API Key（网关脱敏密钥被清空时视为需重新填写）`)
    }
  }
  return errors
}

