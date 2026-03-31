/**
 * 面板本地草稿（localStorage），用于供应商/频道/Agent 矩阵等「避免把网关脱敏配置写回」的场景。
 *
 * - 各页使用独立 key（如 openclaw-ui-draft-providers），勿共用以免结构冲突
 * - downloadJsonFile / pickJsonFile：导出导入备份，与网关持久化无关
 */
export function loadLocalDraft<T>(key: string): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function saveLocalDraft<T>(key: string, value: T) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(key, JSON.stringify(value))
}

export function clearLocalDraft(key: string) {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(key)
}

export function buildTimestampedJsonFilename(prefix: string, now = new Date()) {
  return `${prefix}-${now.toISOString().replace(/[:.]/g, '-')}.json`
}

export function downloadJsonFile(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function downloadDraftBackup(prefix: string, payload: unknown) {
  downloadJsonFile(buildTimestampedJsonFilename(prefix), payload)
}

export function pickJsonFile(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) {
        reject(new Error('未选择文件'))
        return
      }
      try {
        const text = await file.text()
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('JSON 文件解析失败'))
      }
    }
    input.click()
  })
}
