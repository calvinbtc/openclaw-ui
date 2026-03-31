import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  Bot,
  Plug,
  Coins,
  ClipboardList,
  ScrollText,
  GitFork,
  Settings,
  Shield,
  Radio,
  Puzzle,
  ChevronLeft,
  ChevronRight,
  Moon,
  Sun,
  Bell,
  Search,
  MessageSquare,
  Menu,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { interventionLatestTs } from '@/lib/interventions'
import { useThemeStore } from '@/stores/theme'
import { useGatewayStore } from '@/stores/gateway'
import { useNotificationStore } from '@/stores/notifications'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { usePanelInterventionsStore } from '@/stores/panel-interventions'

/** 侧栏路由表：新增页面时请同步在 App.tsx 增加 Route，并保持 path 一致 */
const navItems = [
  { path: '/', icon: LayoutDashboard, label: '系统总览' },
  { path: '/agents', icon: Bot, label: 'Agent 矩阵' },
  { path: '/providers', icon: Plug, label: '供应商管理' },
  { path: '/channels', icon: Radio, label: '频道管理' },
  { path: '/skills', icon: Puzzle, label: 'Skills 管理' },
  { path: '/usage', icon: Coins, label: '用量统计' },
  { path: '/tasks', icon: ClipboardList, label: '任务看板' },
  { path: '/logs', icon: ScrollText, label: '实时日志' },
  { path: '/collaboration', icon: GitFork, label: '协作追踪' },
  { path: '/chat', icon: MessageSquare, label: '对话面板' },
  { path: '/audit', icon: Shield, label: '审计日志' },
  { path: '/settings', icon: Settings, label: '系统设置' },
]

export default function Layout() {
  const [collapsed, setCollapsed] = useState(false)
  const [search, setSearch] = useState('')
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const { dark, toggle } = useThemeStore()
  const navigate = useNavigate()
  const location = useLocation()
  const connected = useGatewayStore((s) => s.connected)
  const pairingStatus = useGatewayStore((s) => s.pairingStatus)
  const updateAvailable = useGatewayStore((s) => s.updateAvailable)
  const notificationsEnabled = useNotificationStore((s) => s.enabled)
  const topbarGateway = useNotificationStore((s) => s.topbarGateway)
  const topbarPairing = useNotificationStore((s) => s.topbarPairing)
  const topbarUpdate = useNotificationStore((s) => s.topbarUpdate)
  const topbarIntervention = useNotificationStore((s) => s.topbarIntervention)
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const refreshPanelPolicy = usePanelPolicyStore((s) => s.refreshPolicy)
  const interventionDraft = usePanelInterventionsStore((s) => s.map)

  useEffect(() => {
    void refreshPanelPolicy()
    void usePanelInterventionsStore.getState().hydrate()
    const refreshInterventions = () => {
      void usePanelInterventionsStore.getState().hydrate()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshInterventions()
    }
    window.addEventListener('focus', refreshInterventions)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', refreshInterventions)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshPanelPolicy])

  const filteredNav = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []
    return navItems.filter((item) => item.label.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)).slice(0, 6)
  }, [search])

  const notices = useMemo(() => {
    const list: Array<{ id: string; title: string; desc: string; path?: string }> = []
    const interventionRecords = Object.values(interventionDraft)
    const pendingInterventions = interventionRecords.filter((item) => item.status === 'pending_review')
    const latestIntervention = [...interventionRecords].sort((a, b) => {
      return interventionLatestTs(b) - interventionLatestTs(a)
    })[0]
    if (!notificationsEnabled) {
      list.push({ id: 'muted', title: '通知已静默', desc: '你已在系统设置中关闭通知提醒。' })
      return list
    }
    if (!connected && topbarGateway) list.push({ id: 'offline', title: 'Gateway 未连接', desc: '请检查后端服务或网络连接。', path: '/settings' })
    if (pairingStatus === 'pending' && topbarPairing) list.push({ id: 'pairing', title: '设备等待配对批准', desc: '批准后可解锁完整操作能力。', path: '/settings' })
    if (topbarUpdate && updateAvailable?.latestVersion && updateAvailable.currentVersion !== updateAvailable.latestVersion) {
      list.push({
        id: 'update',
        title: `发现新版本 ${updateAvailable.latestVersion}`,
        desc: `当前版本 ${updateAvailable.currentVersion}，可前往系统总览升级。`,
        path: '/',
      })
    }
    if (readOnly) {
      list.push({
        id: 'panel-read-only',
        title: '面板当前处于只读模式',
        desc: '所有写操作都会被服务端拒绝，可前往系统设置解除。',
        path: '/settings',
      })
    } else if (!allowMutations) {
      list.push({
        id: 'panel-mutations-disabled',
        title: '面板当前已禁用变更操作',
        desc: '重置、删除、执行任务等请求会被拦截，可前往系统设置开启。',
        path: '/settings',
      })
    }
    if (topbarIntervention && pendingInterventions.length > 0) {
      list.push({
        id: 'intervention-pending',
        title: `有 ${pendingInterventions.length} 条人工介入待审批`,
        desc: '来自任务看板本地草稿记录，可前往任务看板继续处理。',
        path: '/tasks',
      })
    }
    if (topbarIntervention && latestIntervention) {
      const latestTime = new Date(interventionLatestTs(latestIntervention)).toLocaleString('zh-CN')
      list.push({
        id: 'intervention-latest',
        title: '最近有新的人工介入动态',
        desc: `最近更新时间 ${latestTime}；当前介入记录来自任务看板本地草稿。`,
        path: '/tasks',
      })
    }
    if (list.length === 0) {
      list.push({ id: 'ok', title: '暂无新的系统提醒', desc: '当前网关状态正常。' })
    }
    return list
  }, [
    connected,
    interventionDraft,
    notificationsEnabled,
    pairingStatus,
    readOnly,
    allowMutations,
    topbarGateway,
    topbarIntervention,
    topbarPairing,
    topbarUpdate,
    updateAvailable,
  ])

  const unreadCount = notices[0]?.id === 'ok' || notices[0]?.id === 'muted' ? 0 : notices.length

  useEffect(() => {
    setMobileNavOpen(false)
    setNoticeOpen(false)
  }, [location.pathname])

  const sidebarContent = (
    <>
      <div className="flex items-center gap-2 px-4 h-14 border-b shrink-0">
        <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold text-sm shrink-0">
          OC
        </div>
        {!collapsed && (
          <span className="font-semibold text-sm truncate">OpenClaw 控制面板</span>
        )}
      </div>

      <nav className="flex-1 py-2 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 mx-2 px-3 py-2.5 rounded-md text-sm transition-colors',
                isActive
                  ? 'bg-primary/10 text-primary font-medium'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )
            }
            onClick={() => setMobileNavOpen(false)}
          >
            <item.icon className="w-5 h-5 shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </nav>
    </>
  )

  return (
    <div className={cn('flex h-screen overflow-hidden', dark && 'dark')}>
      <aside
        className={cn(
          'hidden md:flex md:flex-col border-r bg-card transition-all duration-300 shrink-0',
          collapsed ? 'md:w-16' : 'md:w-60',
        )}
      >
        {sidebarContent}

        <div className="border-t p-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-center"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </Button>
        </div>
      </aside>

      {mobileNavOpen && (
        <div className="md:hidden fixed inset-0 z-40">
          <button
            type="button"
            className="absolute inset-0 bg-black/45"
            aria-label="关闭导航"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-card border-r shadow-xl flex flex-col">
            <div className="flex items-center justify-between px-4 h-14 border-b shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold text-sm shrink-0">
                  OC
                </div>
                <span className="font-semibold text-sm truncate">OpenClaw 控制面板</span>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setMobileNavOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <nav className="flex-1 py-2 overflow-y-auto">
              {navItems.map((item) => (
                <NavLink
                  key={`mobile-${item.path}`}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 mx-2 px-3 py-3 rounded-md text-sm transition-colors',
                      isActive
                        ? 'bg-primary/10 text-primary font-medium'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )
                  }
                  onClick={() => setMobileNavOpen(false)}
                >
                  <item.icon className="w-5 h-5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className="h-14 border-b bg-card flex items-center gap-2 md:gap-4 px-3 md:px-6 shrink-0">
          <Button variant="ghost" size="icon" className="md:hidden shrink-0" onClick={() => setMobileNavOpen(true)}>
            <Menu className="w-4 h-4" />
          </Button>
          <div className="relative flex items-center gap-2 flex-1 min-w-0 max-w-md">
            <Search className="w-4 h-4 text-muted-foreground shrink-0" />
            <input
              type="text"
              placeholder="搜索 Agent、任务、日志…"
              className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredNav[0]) {
                  navigate(filteredNav[0].path)
                  setSearch('')
                }
              }}
            />
            {search && filteredNav.length > 0 && (
              <div className="absolute top-12 left-0 z-30 w-full rounded-lg border bg-card shadow-lg p-2">
                {filteredNav.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    className={cn(
                      'w-full text-left rounded-md px-3 py-2 text-sm hover:bg-accent transition-colors',
                      location.pathname === item.path && 'bg-accent',
                    )}
                    onClick={() => {
                      navigate(item.path)
                      setSearch('')
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 md:gap-2 shrink-0">
            <div className="relative">
              <Button variant="ghost" size="icon" className="relative" onClick={() => setNoticeOpen((v) => !v)}>
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-destructive rounded-full" />}
              </Button>
              {noticeOpen && (
                <div className="absolute right-0 top-11 z-30 w-[min(20rem,calc(100vw-1rem))] rounded-lg border bg-card shadow-lg p-2">
                  <div className="px-2 py-1.5 text-sm font-medium">系统提醒</div>
                  <div className="space-y-1">
                    {notices.map((notice) => (
                      <button
                        key={notice.id}
                        type="button"
                        className="w-full text-left rounded-md px-3 py-2 hover:bg-accent transition-colors"
                        onClick={() => {
                          if (notice.path) navigate(notice.path)
                          setNoticeOpen(false)
                        }}
                      >
                        <div className="text-sm font-medium">{notice.title}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{notice.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Button variant="ghost" size="icon" onClick={toggle}>
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
            <div className="hidden sm:flex w-8 h-8 rounded-full bg-primary/20 items-center justify-center text-xs font-medium text-primary">
              管
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-3 sm:p-4 md:p-6 bg-muted/30">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
