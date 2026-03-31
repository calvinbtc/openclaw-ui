import { create } from 'zustand'
import { api } from '@/lib/api'
import type { SessionInterventionRecord } from '@/lib/interventions'
import { loadInterventionDraft, TASKBOARD_INTERVENTION_DRAFT_KEY } from '@/lib/interventions'
import { clearLocalDraft } from '@/lib/local-draft'
import { toast } from '@/lib/toast'

interface PanelInterventionsState {
  map: Record<string, SessionInterventionRecord>
  hydrated: boolean
  loading: boolean
  error: string | null
  persistencePath: string | null
  hydrate: () => Promise<void>
  upsert: (record: SessionInterventionRecord) => Promise<void>
  remove: (sessionKey: string) => Promise<void>
}

export const usePanelInterventionsStore = create<PanelInterventionsState>((set, get) => ({
  map: {},
  hydrated: false,
  loading: false,
  error: null,
  persistencePath: null,

  hydrate: async () => {
    set({ loading: true, error: null })
    try {
      const data = await api.interventionsGet()
      let map = data.records ?? {}
      const local = loadInterventionDraft() ?? {}
      const localKeys = Object.keys(local)
      if (localKeys.length > 0 && Object.keys(map).length === 0) {
        for (const k of localKeys) {
          try {
            await api.interventionUpsert(local[k])
          } catch {
            /* 单条失败不阻断整体迁移 */
          }
        }
        clearLocalDraft(TASKBOARD_INTERVENTION_DRAFT_KEY)
        const again = await api.interventionsGet()
        map = again.records ?? {}
      }
      set({
        map,
        hydrated: true,
        loading: false,
        persistencePath: data.persistencePath ?? null,
        error: null,
      })
    } catch (e) {
      const local = loadInterventionDraft() ?? {}
      const fallback = Object.keys(local).length > 0 ? local : get().map
      set({
        map: fallback,
        hydrated: true,
        loading: false,
        error: e instanceof Error ? e.message : '加载失败',
        persistencePath: null,
      })
      if (Object.keys(local).length > 0) {
        toast('无法从面板后端加载人工介入，已使用浏览器本地草稿', 'info')
      }
    }
  },

  upsert: async (record) => {
    const data = await api.interventionUpsert(record)
    set((s) => ({ map: { ...s.map, [record.sessionKey]: data.record } }))
  },

  remove: async (sessionKey) => {
    await api.interventionDelete(sessionKey)
    set((s) => {
      const next = { ...s.map }
      delete next[sessionKey]
      return { map: next }
    })
  },
}))
