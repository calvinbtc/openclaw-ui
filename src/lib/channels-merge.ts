import { deepClone } from '@/lib/config-merge-root'
import type { ChannelConfig, ConfigField } from '@/lib/channels-config'

/** UI 字段 key → OpenClaw 配置中的 camelCase 键（与 snakeToCamel 结果不一致时） */
const CHANNEL_FIELD_ALIASES: Record<string, Record<string, string>> = {
  telegram: { allowed_users: 'allowFrom' },
}

export function snakeToCamelKey(key: string): string {
  return key.replace(/_([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())
}

export function looksLikeMaskedSecret(s: string): boolean {
  const t = s.trim()
  if (!t) return false
  if (t.includes('****')) return true
  if (/_hidden$/i.test(t)) return true
  if (/^cli_[a-z0-9]+/i.test(t) && t.includes('*')) return true
  return false
}

function coerceFieldValue(field: ConfigField, configKey: string): unknown {
  if (field.type === 'toggle') {
    return field.value === 'true'
  }
  const raw = field.value.trim()
  if (field.type === 'textarea') {
    if (configKey === 'allowFrom') {
      return raw ? raw.split('\n').map((l) => l.trim()).filter(Boolean) : []
    }
    return field.value
  }
  return raw
}

function mergeOneChannel(channel: ChannelConfig, prev: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...prev }
  next.enabled = channel.enabled
  next.configured = channel.enabled

  const aliases = CHANNEL_FIELD_ALIASES[channel.type] ?? {}

  for (const field of channel.fields) {
    const configKey = aliases[field.key] ?? snakeToCamelKey(field.key)

    if (looksLikeMaskedSecret(field.value)) {
      if (prev[configKey] !== undefined) continue
      continue
    }

    if (field.type === 'password' && !field.value.trim()) {
      next[configKey] = ''
      continue
    }

    next[configKey] = coerceFieldValue(field, configKey)
  }

  if ('boundAgents' in prev) {
    next.boundAgents = [...(channel.boundAgents ?? [])]
  }
  if ('defaultAgent' in prev) {
    next.defaultAgent = channel.defaultAgent?.trim() ?? ''
  }

  return next
}

export function mergeChannelsIntoConfigRoot(
  root: Record<string, unknown>,
  channels: ChannelConfig[],
  hiddenTypes: string[],
): { root: Record<string, unknown>; skippedCustom: string[] } {
  const out = deepClone(root)
  const chRoot = (out.channels as Record<string, unknown> | undefined) ?? {}
  const nextChannels: Record<string, unknown> = { ...chRoot }

  const skippedCustom: string[] = []

  for (const c of channels) {
    if (c.template) continue
    if (c.custom || /^custom-\d+$/i.test(c.type)) {
      skippedCustom.push(c.name?.trim() || c.type)
      continue
    }

    const prevRaw = nextChannels[c.type]
    const prev =
      prevRaw && typeof prevRaw === 'object' && !Array.isArray(prevRaw)
        ? (prevRaw as Record<string, unknown>)
        : {}

    nextChannels[c.type] = mergeOneChannel(c, prev)
  }

  for (const ht of hiddenTypes) {
    if (/^custom-\d+$/i.test(ht)) continue
    const prevRaw = nextChannels[ht]
    const prev =
      prevRaw && typeof prevRaw === 'object' && !Array.isArray(prevRaw)
        ? (prevRaw as Record<string, unknown>)
        : {}
    nextChannels[ht] = { ...prev, enabled: false, configured: false }
  }

  out.channels = nextChannels
  return { root: out, skippedCustom }
}

export function validateChannelsForGatewayPush(
  channels: ChannelConfig[],
  configChannels?: Record<string, unknown> | null,
): string[] {
  const errors: string[] = []
  for (const c of channels) {
    if (c.template || c.custom || /^custom-\d+$/i.test(c.type)) continue
    if (!c.name.trim()) errors.push(`频道类型「${c.type}」名称不能为空`)
    const missingRequired = c.fields.filter((field) => field.required && !field.value.trim())
    if (c.enabled && missingRequired.length > 0) {
      errors.push(
        `「${c.name || c.type}」已启用但缺少：${missingRequired.map((item) => item.label).join('、')}`,
      )
    }
    const invalidUrlFields = c.fields.filter(
      (field) => field.type === 'url' && field.value.trim(),
    ).filter((field) => {
      try {
        const u = new URL(field.value.trim())
        return !['http:', 'https:'].includes(u.protocol)
      } catch {
        return true
      }
    })
    if (invalidUrlFields.length > 0) {
      errors.push(
        `「${c.name || c.type}」中以下地址需为 http/https URL：${invalidUrlFields.map((f) => f.label).join('、')}`,
      )
    }
  }

  if (configChannels && typeof configChannels === 'object') {
    for (const c of channels) {
      if (c.template || c.custom || /^custom-\d+$/i.test(c.type)) continue
      const prevRaw = configChannels[c.type]
      const prev =
        prevRaw && typeof prevRaw === 'object' && !Array.isArray(prevRaw)
          ? (prevRaw as Record<string, unknown>)
          : undefined
      const aliases = CHANNEL_FIELD_ALIASES[c.type] ?? {}
      for (const field of c.fields) {
        if (!field.required || !c.enabled) continue
        if (!looksLikeMaskedSecret(field.value)) continue
        const ck = aliases[field.key] ?? snakeToCamelKey(field.key)
        if (prev?.[ck] === undefined) {
          errors.push(
            `「${c.name || c.type}」的「${field.label}」仍为脱敏占位且配置中无该字段，请填入真实值后再提交`,
          )
        }
      }
    }
  }

  return errors
}
