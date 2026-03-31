import { clearLocalDraft, downloadDraftBackup, pickJsonFile } from '@/lib/local-draft'
import { toast } from '@/lib/toast'

export function exportDraftWithFeedback(prefix: string, payload: unknown, successMessage: string) {
  downloadDraftBackup(prefix, payload)
  toast(successMessage, 'success')
}

interface ImportDraftWithFeedbackOptions<TInput, TApplied = TInput> {
  blocked?: boolean
  blockedMessage?: string
  parse?: (payload: TInput) => TApplied
  apply: (value: TApplied) => void
  onImported?: (value: TApplied) => void
  successMessage: string
}

export async function importDraftWithFeedback<TInput, TApplied = TInput>({
  blocked = false,
  blockedMessage = '当前已禁用变更操作',
  parse,
  apply,
  onImported,
  successMessage,
}: ImportDraftWithFeedbackOptions<TInput, TApplied>) {
  if (blocked) {
    toast(blockedMessage, 'error')
    return false
  }

  try {
    const payload = await pickJsonFile() as TInput
    const nextValue = parse ? parse(payload) : (payload as unknown as TApplied)
    apply(nextValue)
    onImported?.(nextValue)
    toast(successMessage, 'success')
    return true
  } catch (e) {
    toast(e instanceof Error ? e.message : '导入失败', 'error')
    return false
  }
}

interface ResetDraftWithFeedbackOptions {
  blocked?: boolean
  blockedMessage?: string
  storageKey: string
  reset: () => void
  onReset?: () => void
  successMessage?: string
}

export function resetDraftWithFeedback({
  blocked = false,
  blockedMessage = '当前已禁用变更操作',
  storageKey,
  reset,
  onReset,
  successMessage = '已恢复为 Gateway 数据',
}: ResetDraftWithFeedbackOptions) {
  if (blocked) {
    toast(blockedMessage, 'error')
    return false
  }

  reset()
  clearLocalDraft(storageKey)
  onReset?.()
  toast(successMessage, 'success')
  return true
}
