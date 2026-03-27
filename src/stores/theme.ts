import { create } from 'zustand'

export type ThemeMode = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'openclaw-ui-theme'

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolveDark(mode: ThemeMode): boolean {
  return mode === 'dark' || (mode === 'system' && getSystemDark())
}

function applyTheme(mode: ThemeMode): boolean {
  const dark = resolveDark(mode)
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', dark)
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, mode)
  }
  return dark
}

function getInitialMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system'
  const saved = window.localStorage.getItem(STORAGE_KEY)
  if (saved === 'light' || saved === 'dark' || saved === 'system') return saved
  return 'system'
}

interface ThemeState {
  themeMode: ThemeMode
  dark: boolean
  setTheme: (mode: ThemeMode) => void
  toggle: () => void
}

export const useThemeStore = create<ThemeState>((set) => ({
  themeMode: getInitialMode(),
  dark: applyTheme(getInitialMode()),
  setTheme: (mode) =>
    set(() => ({
      themeMode: mode,
      dark: applyTheme(mode),
    })),
  toggle: () =>
    set((s) => {
      const nextMode: ThemeMode = s.dark ? 'light' : 'dark'
      return {
        themeMode: nextMode,
        dark: applyTheme(nextMode),
      }
    }),
}))
