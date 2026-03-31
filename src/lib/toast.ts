type ToastType = 'success' | 'error' | 'info'

import { useNotificationStore } from '@/stores/notifications'

let container: HTMLDivElement | null = null

function ensureContainer() {
  if (container) return container
  container = document.createElement('div')
  container.id = 'toast-container'
  container.style.cssText =
    'position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none;'
  document.body.appendChild(container)
  return container
}

const colors: Record<ToastType, string> = {
  success: 'background:#059669;color:#fff;',
  error: 'background:#e11d48;color:#fff;',
  info: 'background:#2563eb;color:#fff;',
}

export function toast(message: string, type: ToastType = 'info', durationMs = 3000) {
  const prefs = useNotificationStore.getState()
  if (!prefs.enabled) return
  if (type === 'success' && !prefs.toastSuccess) return
  if (type === 'error' && !prefs.toastError) return
  if (type === 'info' && !prefs.toastInfo) return
  const c = ensureContainer()
  const el = document.createElement('div')
  el.textContent = message
  el.style.cssText = `${colors[type]}padding:10px 18px;border-radius:8px;font-size:13px;box-shadow:0 4px 12px rgba(0,0,0,.15);opacity:0;transform:translateX(40px);transition:all .25s ease;pointer-events:auto;max-width:360px;`
  c.appendChild(el)
  requestAnimationFrame(() => {
    el.style.opacity = '1'
    el.style.transform = 'translateX(0)'
  })
  setTimeout(() => {
    el.style.opacity = '0'
    el.style.transform = 'translateX(40px)'
    setTimeout(() => el.remove(), 300)
  }, durationMs)
}
