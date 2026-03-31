export function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

/**
 * 从 config.get 的 data 中取可合并的根对象：优先完整 raw JSON，否则用 parsed（可能丢失未展开字段）。
 */
export function configPayloadToMergeRoot(data: { raw?: string; parsed?: unknown }): Record<string, unknown> {
  if (typeof data.raw === 'string' && data.raw.trim()) {
    try {
      const o = JSON.parse(data.raw) as unknown
      if (o && typeof o === 'object' && !Array.isArray(o)) {
        return deepClone(o as Record<string, unknown>)
      }
    } catch {
      /* use parsed */
    }
  }
  if (data.parsed && typeof data.parsed === 'object' && !Array.isArray(data.parsed)) {
    return deepClone(data.parsed as Record<string, unknown>)
  }
  return {}
}

export function stringifyConfigRoot(root: Record<string, unknown>): string {
  return `${JSON.stringify(root, null, 2)}\n`
}
