import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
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
  const { dark, toggle } = useThemeStore()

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
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="搜索 Agent、任务、日志…"
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="relative">
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-destructive rounded-full" />
            </Button>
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
