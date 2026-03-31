import { useEffect, useState } from 'react'
import { clearLocalDraft, loadLocalDraft, saveLocalDraft } from '@/lib/local-draft'

interface UseLocalDraftPersistenceOptions<T> {
  storageKey: string
  value: T
  hasDraft: boolean
  onHydrate: (value: T) => void
  fallbackValue?: T
}

export function useLocalDraftPersistence<T>({
  storageKey,
  value,
  hasDraft,
  onHydrate,
  fallbackValue,
}: UseLocalDraftPersistenceOptions<T>) {
  const [draftHydrated, setDraftHydrated] = useState(false)

  useEffect(() => {
    if (draftHydrated) return
    const stored = loadLocalDraft<T>(storageKey)
    if (stored != null) onHydrate(stored)
    else if (fallbackValue !== undefined) onHydrate(fallbackValue)
    setDraftHydrated(true)
  }, [draftHydrated, fallbackValue, onHydrate, storageKey])

  useEffect(() => {
    if (!draftHydrated) return
    if (hasDraft) saveLocalDraft(storageKey, value)
    else clearLocalDraft(storageKey)
  }, [draftHydrated, hasDraft, storageKey, value])

  return { draftHydrated }
}
