import { create } from 'zustand'
import { api } from '@/lib/api'

export interface PanelPolicyState {
  readOnly: boolean
  allowMutations: boolean
  loaded: boolean
  loading: boolean
  error: string | null
  refreshPolicy: () => Promise<void>
  savePolicy: (next: { readOnly: boolean; allowMutations: boolean }) => Promise<void>
}

export const usePanelPolicyStore = create<PanelPolicyState>((set) => ({
  readOnly: false,
  allowMutations: true,
  loaded: false,
  loading: false,
  error: null,
  refreshPolicy: async () => {
    set((state) => ({ ...state, loading: true, error: null }))
    try {
      const res = await api.panelPolicyGet()
      set({
        readOnly: !!res.data?.readOnly,
        allowMutations: !!res.data?.allowMutations,
        loaded: true,
        loading: false,
        error: null,
        refreshPolicy: usePanelPolicyStore.getState().refreshPolicy,
        savePolicy: usePanelPolicyStore.getState().savePolicy,
      })
    } catch (e) {
      set((state) => ({
        ...state,
        loaded: true,
        loading: false,
        error: e instanceof Error ? e.message : '加载面板策略失败',
      }))
    }
  },
  savePolicy: async (next) => {
    set((state) => ({ ...state, loading: true, error: null }))
    try {
      const res = await api.panelPolicySet(next)
      set({
        readOnly: !!res.data?.readOnly,
        allowMutations: !!res.data?.allowMutations,
        loaded: true,
        loading: false,
        error: null,
        refreshPolicy: usePanelPolicyStore.getState().refreshPolicy,
        savePolicy: usePanelPolicyStore.getState().savePolicy,
      })
    } catch (e) {
      set((state) => ({
        ...state,
        loading: false,
        error: e instanceof Error ? e.message : '保存面板策略失败',
      }))
      throw e
    }
  },
}))
