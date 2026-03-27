import { useMemo, useState } from 'react'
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
  Radio,
  Puzzle,
  ChevronLeft,
  ChevronRight,
  Moon,
  Sun,
  Bell,
  Search,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useThemeStore } from '@/stores/theme'
import { useGatewayStore } from '@/stores/gateway'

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
  { path: '/settings', icon: Settings, label: '系统设置' },
]

export default function Layout() {
  const [collapsed, setCollapsed] = useState(false)
  const [search, setSearch] = useState('')
  const [noticeOpen, setNoticeOpen] = useState(false)
  const { dark, toggle } = useThemeStore()
  const navigate = useNavigate()
  const location = useLocation()
  const connected = useGatewayStore((s) => s.connected)
  const pairingStatus = useGatewayStore((s) => s.pairingStatus)
  const updateAvailable = useGatewayStore((s) => s.updateAvailable)

  const filteredNav = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []
    return navItems.filter((item) => item.label.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)).slice(0, 6)
  }, [search])

  const notices = useMemo(() => {
    const list = []
    if (!connected) list.push({ id: 'offline', title: 'Gateway 未连接', desc: '请检查后端服务或网络连接。' })
    if (pairingStatus === 'pending') list.push({ id: 'pairing', title: '设备等待配对批准', desc: '批准后可解锁完整操作能力。' })
    if (updateAvailable?.latestVersion && updateAvailable.currentVersion !== updateAvailable.latestVersion) {
      list.push({
        id: 'update',
        title: `发现新版本 ${updateAvailable.latestVersion}`,
        desc: `当前版本 ${updateAvailable.currentVersion}，可前往系统总览升级。`,
      })
    }
    if (list.length === 0) {
      list.push({ id: 'ok', title: '暂无新的系统提醒', desc: '当前网关状态正常。' })
    }
    return list
  }, [connected, pairingStatus, updateAvailable])

  const unreadCount = notices[0]?.id === 'ok' ? 0 : notices.length

  return (
    <div className={cn('flex h-screen overflow-hidden', dark && 'dark')}>
      {/* Sidebar */}
      <aside
        className={cn(
          'flex flex-col border-r bg-card transition-all duration-300 shrink-0',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-2 px-4 h-14 border-b shrink-0">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold text-sm shrink-0">
            OC
          </div>
          {!collapsed && (
            <span className="font-semibold text-sm truncate">OpenClaw 控制面板</span>
          )}
        </div>

        {/* Nav */}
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
            >
              <item.icon className="w-5 h-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Collapse toggle */}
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

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className="h-14 border-b bg-card flex items-center justify-between px-6 shrink-0">
          <div className="relative flex items-center gap-2 flex-1 max-w-md">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="搜索 Agent、任务、日志…"
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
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
                <div className="absolute top-12 left-0 z-30 w-full max-w-md rounded-lg border bg-card shadow-lg p-2">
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
          <div className="flex items-center gap-2">
            <div className="relative">
              <Button variant="ghost" size="icon" className="relative" onClick={() => setNoticeOpen((v) => !v)}>
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-destructive rounded-full" />}
              </Button>
              {noticeOpen && (
                <div className="absolute right-0 top-11 z-30 w-80 rounded-lg border bg-card shadow-lg p-2">
                  <div className="px-2 py-1.5 text-sm font-medium">系统提醒</div>
                  <div className="space-y-1">
                    {notices.map((notice) => (
                      <div key={notice.id} className="rounded-md px-3 py-2 hover:bg-accent">
                        <div className="text-sm font-medium">{notice.title}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{notice.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Button variant="ghost" size="icon" onClick={toggle}>
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
            <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-medium text-primary">
              管
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-6 bg-muted/30">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
