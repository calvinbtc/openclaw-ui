type StringLike = string | string[] | undefined

function firstString(value: StringLike): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const trimmed = item.trim()
      if (trimmed) return trimmed
    }
  }
  return null
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function toTimestamp(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value)
    if (Number.isFinite(numeric) && numeric > 0) return numeric
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function normalizeLimit(value: unknown, fallback = 200, max = 200): number {
  const raw = typeof value === 'string' || Array.isArray(value) ? firstString(value as StringLike) : null
  const parsed = raw ? Number(raw) : fallback
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.min(Math.max(1, Math.floor(parsed)), max)
}

function normalizeOffset(value: unknown): number {
  const raw = typeof value === 'string' || Array.isArray(value) ? firstString(value as StringLike) : null
  const parsed = raw ? Number(raw) : 0
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.floor(parsed)
}

function pickString(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const direct = asString(row[key])
    if (direct) return direct
    if (key.includes('.')) {
      const [first, second] = key.split('.')
      const nested = asObject(row[first])
      const nestedValue = nested ? asString(nested[second]) : null
      if (nestedValue) return nestedValue
    }
  }
  return null
}

function pickNumber(row: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const direct = row[key]
    if (typeof direct === 'number' && Number.isFinite(direct)) return direct
    if (key.includes('.')) {
      const [first, second] = key.split('.')
      const nested = asObject(row[first])
      const nestedValue = nested?.[second]
      if (typeof nestedValue === 'number' && Number.isFinite(nestedValue)) return nestedValue
    }
  }
  return null
}

function normalizeRangeMeta(query: Record<string, unknown>) {
  return {
    key: firstString(query.key as StringLike),
    startDate: firstString(query.startDate as StringLike),
    endDate: firstString(query.endDate as StringLike),
    days: (() => {
      const raw = firstString(query.days as StringLike)
      if (!raw) return null
      const parsed = Number(raw)
      return Number.isFinite(parsed) ? parsed : null
    })(),
    window: firstString((query.window ?? query.range ?? query.preset) as StringLike),
    limit: (() => {
      const raw = firstString(query.limit as StringLike)
      if (!raw) return null
      const parsed = Number(raw)
      return Number.isFinite(parsed) ? parsed : null
    })(),
  }
}

interface SessionIndexRow {
  sessionKey: string
  sessionId: string | null
  agentId: string
  provider: string
  model: string
  channel: string
  label: string
  latencyMs: number | null
  timestamp: string | number | null
  totalTokens: number
  totalCost: number
  inputTokens: number
  outputTokens: number
}

interface LedgerEntry extends SessionIndexRow {
  eventType: string
  partial: boolean
  source: 'gateway-log' | 'derived-session-summary'
  role?: string
  content?: string
}

type LedgerSortKey = 'timestamp' | 'totalTokens' | 'totalCost' | 'latencyMs'

function buildSessionIndex(rawUsage: unknown) {
  const usage = asObject(rawUsage) ?? {}
  const sessions = asArray(usage.sessions)
  const bySessionKey = new Map<string, SessionIndexRow>()
  const bySessionId = new Map<string, SessionIndexRow>()

  for (const item of sessions) {
    const row = asObject(item) ?? {}
    const usageRow = asObject(row.usage) ?? {}
    const sessionKey = asString(row.key) ?? ''
    if (!sessionKey) continue
    const sessionId = asString(row.sessionId)
    const lastBreakdown = asArray(usageRow.dailyBreakdown)
      .map((entry) => asObject(entry))
      .filter(Boolean)
      .map((entry) => asString(entry?.date))
      .filter(Boolean)
      .sort()
      .pop() ?? null
    const lastModelBreakdown = asArray(usageRow.dailyModelUsage)
      .map((entry) => asObject(entry))
      .filter(Boolean)
      .map((entry) => asString(entry?.date))
      .filter(Boolean)
      .sort()
      .pop() ?? null
    const rowTimestamp = row.updatedAt ?? lastBreakdown ?? lastModelBreakdown ?? null
    const latency = asObject(usageRow.latency)
    const mapped: SessionIndexRow = {
      sessionKey,
      sessionId,
      agentId: asString(row.agentId) ?? 'unknown',
      provider: asString(row.modelProvider) ?? 'unknown',
      model: asString(row.model) ?? 'unknown',
      channel: asString(row.channel) ?? 'unknown',
      label: asString(row.label) ?? sessionKey,
      latencyMs: pickNumber(latency ?? {}, ['avgMs', 'p95Ms']),
      timestamp: rowTimestamp,
      totalTokens: asNumber(usageRow.totalTokens),
      totalCost: asNumber(usageRow.totalCost),
      inputTokens: asNumber(usageRow.input),
      outputTokens: asNumber(usageRow.output),
    }
    bySessionKey.set(sessionKey, mapped)
    if (sessionId) bySessionId.set(sessionId, mapped)
  }

  return { bySessionKey, bySessionId }
}

function normalizeGatewayLogEntries(rawLogs: unknown, sessionIndex: ReturnType<typeof buildSessionIndex>) {
  const payload = asObject(rawLogs) ?? {}
  const logs = asArray(payload.logs)

  return logs
    .map((item) => {
      const row = asObject(item) ?? {}
      const timestampRaw =
        row.timestamp ?? row.createdAt ?? row.updatedAt ?? row.time ?? row.at ?? row.occurredAt ?? null
      const sessionKey = pickString(row, ['sessionKey', 'key', 'session.key', 'meta.sessionKey']) ?? ''
      const sessionId = pickString(row, ['sessionId', 'meta.sessionId'])
      const indexed =
        (sessionKey ? sessionIndex.bySessionKey.get(sessionKey) : null) ??
        (sessionId ? sessionIndex.bySessionId.get(sessionId) : null) ??
        null
      const agentId = pickString(row, ['agentId', 'agent.id', 'meta.agentId']) ?? indexed?.agentId ?? 'unknown'
      const provider =
        pickString(row, ['provider', 'modelProvider', 'meta.provider', 'meta.modelProvider']) ??
        indexed?.provider ??
        'unknown'
      const model = pickString(row, ['model', 'meta.model']) ?? indexed?.model ?? 'unknown'
      const inputTokens =
        pickNumber(row, ['inputTokens', 'input', 'promptTokens', 'usage.input']) ?? indexed?.inputTokens ?? 0
      const outputTokens =
        pickNumber(row, ['outputTokens', 'output', 'completionTokens', 'usage.output']) ?? indexed?.outputTokens ?? 0
      const totalTokens =
        pickNumber(row, ['totalTokens', 'tokens', 'usage.totalTokens']) ??
        (inputTokens + outputTokens) ??
        indexed?.totalTokens ??
        0
      const totalCost =
        pickNumber(row, ['totalCost', 'cost', 'usage.totalCost', 'usdCost']) ?? indexed?.totalCost ?? 0
      const latencyMs =
        pickNumber(row, ['latencyMs', 'durationMs', 'latency.avgMs']) ?? indexed?.latencyMs ?? null
      const eventType = pickString(row, ['eventType', 'type', 'name']) ?? (asString(row.role) ? `role:${asString(row.role)}` : 'usage_log')
      const content = pickString(row, ['content', 'message', 'text', 'summary']) ?? ''
      const partial =
        row.partial === true ||
        !sessionKey ||
        agentId === 'unknown' ||
        provider === 'unknown' ||
        model === 'unknown'

      return {
        timestamp: timestampRaw == null ? null : (typeof timestampRaw === 'string' || typeof timestampRaw === 'number' ? timestampRaw : null),
        sessionKey: sessionKey || indexed?.sessionKey || 'unknown',
        sessionId: sessionId ?? indexed?.sessionId ?? null,
        agentId,
        provider,
        model,
        inputTokens,
        outputTokens,
        totalTokens,
        totalCost,
        latencyMs,
        eventType,
        partial,
        source: 'gateway-log' as const,
        role: asString(row.role) ?? undefined,
        content: content || undefined,
        channel: pickString(row, ['channel', 'meta.channel']) ?? indexed?.channel ?? undefined,
        label: pickString(row, ['label', 'sessionLabel']) ?? indexed?.label ?? undefined,
      } satisfies LedgerEntry
    })
    .sort((a, b) => (toTimestamp(b.timestamp) ?? 0) - (toTimestamp(a.timestamp) ?? 0))
}

function deriveLedgerEntriesFromSessions(rawUsage: unknown) {
  const sessionIndex = buildSessionIndex(rawUsage)
  return Array.from(sessionIndex.bySessionKey.values())
    .map((session) => ({
      ...session,
      eventType: 'session_summary',
      partial: true,
      source: 'derived-session-summary' as const,
      content: session.label,
      role: undefined,
    }))
    .sort((a, b) => (toTimestamp(b.timestamp) ?? 0) - (toTimestamp(a.timestamp) ?? 0))
}

function filterLedgerEntries(entries: LedgerEntry[], query: Record<string, unknown>) {
  const agentId = firstString(query.agentId as StringLike)
  const sessionKey = firstString(query.sessionKey as StringLike)
  const provider = firstString(query.provider as StringLike)
  const model = firstString(query.model as StringLike)
  const startAt = toTimestamp(firstString(query.startAt as StringLike))
  const endAt = toTimestamp(firstString(query.endAt as StringLike))

  return entries.filter((entry) => {
    if (agentId && entry.agentId !== agentId) return false
    if (sessionKey && !entry.sessionKey.toLowerCase().includes(sessionKey.toLowerCase())) return false
    if (provider && entry.provider !== provider) return false
    if (model && entry.model !== model) return false
    const at = toTimestamp(entry.timestamp)
    if (startAt != null && (at == null || at < startAt)) return false
    if (endAt != null && (at == null || at > endAt)) return false
    return true
  })
}

function sortLedgerEntries(entries: LedgerEntry[], query: Record<string, unknown>) {
  const sortBy = (firstString(query.sortBy as StringLike) ?? 'timestamp') as LedgerSortKey
  const order = firstString(query.order as StringLike) === 'asc' ? 'asc' : 'desc'
  const direction = order === 'asc' ? 1 : -1

  return [...entries].sort((a, b) => {
    const getValue = (entry: LedgerEntry): number => {
      if (sortBy === 'totalTokens') return entry.totalTokens
      if (sortBy === 'totalCost') return entry.totalCost
      if (sortBy === 'latencyMs') return entry.latencyMs ?? -1
      return toTimestamp(entry.timestamp) ?? 0
    }
    const diff = getValue(a) - getValue(b)
    if (diff !== 0) return diff * direction
    return ((toTimestamp(a.timestamp) ?? 0) - (toTimestamp(b.timestamp) ?? 0)) * -1
  })
}

export function buildUsageLedgerPayload(rawLogs: unknown, rawUsage: unknown, query: Record<string, unknown>) {
  const sessionIndex = buildSessionIndex(rawUsage)
  const gatewayLogs = normalizeGatewayLogEntries(rawLogs, sessionIndex)
  const fallbackEntries = gatewayLogs.length > 0 ? [] : deriveLedgerEntriesFromSessions(rawUsage)
  const allEntries = gatewayLogs.length > 0 ? gatewayLogs : fallbackEntries
  const filteredEntries = filterLedgerEntries(allEntries, query)
  const sortedEntries = sortLedgerEntries(filteredEntries, query)
  const offset = normalizeOffset(query.offset)
  const limit = normalizeLimit(query.limit, 50, 200)
  const logs = sortedEntries.slice(offset, offset + limit)
  const totalCount = sortedEntries.length

  return {
    updatedAt: Date.now(),
    source: 'normalized-gateway' as const,
    range: normalizeRangeMeta(query),
    fallbackMode: gatewayLogs.length > 0 ? 'gateway-logs' : 'derived-sessions',
    totalCount,
    offset,
    limit,
    hasMore: offset + logs.length < totalCount,
    partialCount: logs.filter((entry) => entry.partial).length,
    totals: {
      events: totalCount,
      totalTokens: sortedEntries.reduce((sum, entry) => sum + entry.totalTokens, 0),
      totalCost: sortedEntries.reduce((sum, entry) => sum + entry.totalCost, 0),
    },
    logs,
  }
}
