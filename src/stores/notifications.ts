import { create } from 'zustand'

const STORAGE_KEY = 'openclaw-ui-notification-preferences'

export interface NotificationPreferences {
  enabled: boolean
  topbarGateway: boolean
  topbarPairing: boolean
  topbarUpdate: boolean
  topbarIntervention: boolean
  toastSuccess: boolean
  toastError: boolean
  toastInfo: boolean
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  enabled: true,
  topbarGateway: true,
  topbarPairing: true,
  topbarUpdate: true,
  topbarIntervention: true,
  toastSuccess: true,
  toastError: true,
  toastInfo: true,
}

function loadPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PREFERENCES
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>
    return {
      enabled: parsed.enabled ?? DEFAULT_PREFERENCES.enabled,
      topbarGateway: parsed.topbarGateway ?? DEFAULT_PREFERENCES.topbarGateway,
      topbarPairing: parsed.topbarPairing ?? DEFAULT_PREFERENCES.topbarPairing,
      topbarUpdate: parsed.topbarUpdate ?? DEFAULT_PREFERENCES.topbarUpdate,
      topbarIntervention: parsed.topbarIntervention ?? DEFAULT_PREFERENCES.topbarIntervention,
      toastSuccess: parsed.toastSuccess ?? DEFAULT_PREFERENCES.toastSuccess,
      toastError: parsed.toastError ?? DEFAULT_PREFERENCES.toastError,
      toastInfo: parsed.toastInfo ?? DEFAULT_PREFERENCES.toastInfo,
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

function persistPreferences(preferences: NotificationPreferences) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
}

interface NotificationState extends NotificationPreferences {
  setPreference: <K extends keyof NotificationPreferences>(key: K, value: NotificationPreferences[K]) => void
  resetPreferences: () => void
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  ...loadPreferences(),
  setPreference: (key, value) =>
    set((state) => {
      const next = { ...state, [key]: value }
      persistPreferences({
        enabled: next.enabled,
        topbarGateway: next.topbarGateway,
        topbarPairing: next.topbarPairing,
        topbarUpdate: next.topbarUpdate,
        topbarIntervention: next.topbarIntervention,
        toastSuccess: next.toastSuccess,
        toastError: next.toastError,
        toastInfo: next.toastInfo,
      })
      return next
    }),
  resetPreferences: () =>
    set(() => {
      persistPreferences(DEFAULT_PREFERENCES)
      return { ...DEFAULT_PREFERENCES, setPreference: get().setPreference, resetPreferences: get().resetPreferences }
    }),
}))

