/**
 * 根路由：所有业务页挂在 Layout 下，路径与侧栏 src/components/Layout.tsx 保持一致。
 * 首次挂载时拉取 GatewayStore.init()，建立 WebSocket 并触发 REST 刷新。
 */
import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import Layout from '@/components/Layout'
import { useGatewayStore } from '@/stores/gateway'

const Dashboard = lazy(() => import('@/pages/Dashboard'))
const AgentMatrix = lazy(() => import('@/pages/AgentMatrix'))
const Providers = lazy(() => import('@/pages/Providers'))
const Channels = lazy(() => import('@/pages/Channels'))
const Skills = lazy(() => import('@/pages/Skills'))
const Usage = lazy(() => import('@/pages/Usage'))
const TaskBoard = lazy(() => import('@/pages/TaskBoard'))
const LiveLogs = lazy(() => import('@/pages/LiveLogs'))
const Collaboration = lazy(() => import('@/pages/Collaboration'))
const ChatConsole = lazy(() => import('@/pages/ChatConsole'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))
const PanelAuditLog = lazy(() => import('@/pages/PanelAuditLog'))

function RouteLoadingFallback() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-3">
          <div className="h-8 w-40 rounded-md bg-muted" />
          <div className="h-4 w-72 max-w-[80vw] rounded-md bg-muted/80" />
        </div>
        <div className="h-9 w-24 rounded-md bg-muted" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="rounded-xl border bg-card p-5 space-y-3 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-3 flex-1">
                <div className="h-4 w-20 rounded bg-muted" />
                <div className="h-8 w-16 rounded bg-muted/90" />
                <div className="h-3 w-28 rounded bg-muted/70" />
              </div>
              <div className="h-10 w-10 rounded-lg bg-muted" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {[0, 1].map((item) => (
          <div key={item} className="rounded-xl border bg-card p-6 space-y-4 shadow-sm">
            <div className="h-5 w-36 rounded bg-muted" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[0, 1, 2].map((child) => (
                <div key={child} className="rounded-lg border bg-muted/30 p-4 space-y-3">
                  <div className="h-3 w-16 rounded bg-muted" />
                  <div className="h-7 w-10 rounded bg-muted/90" />
                  <div className="h-3 w-24 rounded bg-muted/70" />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="h-3 w-full rounded bg-muted/70" />
              <div className="h-3 w-5/6 rounded bg-muted/60" />
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground pt-2 not-italic">
        <Loader2 className="w-4 h-4 animate-spin" />
        正在加载页面模块...
      </div>
    </div>
  )
}

function withRouteFallback(element: JSX.Element) {
  return <Suspense fallback={<RouteLoadingFallback />}>{element}</Suspense>
}

export default function App() {
  const init = useGatewayStore(s => s.init)
  useEffect(() => { init() }, [])

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={withRouteFallback(<Dashboard />)} />
        <Route path="/agents" element={withRouteFallback(<AgentMatrix />)} />
        <Route path="/providers" element={withRouteFallback(<Providers />)} />
        <Route path="/channels" element={withRouteFallback(<Channels />)} />
        <Route path="/skills" element={withRouteFallback(<Skills />)} />
        <Route path="/usage" element={withRouteFallback(<Usage />)} />
        <Route path="/tasks" element={withRouteFallback(<TaskBoard />)} />
        <Route path="/logs" element={withRouteFallback(<LiveLogs />)} />
        <Route path="/collaboration" element={withRouteFallback(<Collaboration />)} />
        <Route path="/chat" element={withRouteFallback(<ChatConsole />)} />
        <Route path="/audit" element={withRouteFallback(<PanelAuditLog />)} />
        <Route path="/settings" element={withRouteFallback(<SettingsPage />)} />
      </Route>
    </Routes>
  )
}
