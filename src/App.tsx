/**
 * 根路由：所有业务页挂在 Layout 下，路径与侧栏 src/components/Layout.tsx 保持一致。
 * 首次挂载时拉取 GatewayStore.init()，建立 WebSocket 并触发 REST 刷新。
 */
import { useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import Layout from '@/components/Layout'
import { useGatewayStore } from '@/stores/gateway'
import Dashboard from '@/pages/Dashboard'
import AgentMatrix from '@/pages/AgentMatrix'
import Providers from '@/pages/Providers'
import Channels from '@/pages/Channels'
import Skills from '@/pages/Skills'
import Usage from '@/pages/Usage'
import TaskBoard from '@/pages/TaskBoard'
import LiveLogs from '@/pages/LiveLogs'
import Collaboration from '@/pages/Collaboration'
import SettingsPage from '@/pages/SettingsPage'

export default function App() {
  const init = useGatewayStore(s => s.init)
  useEffect(() => { init() }, [])

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/agents" element={<AgentMatrix />} />
        <Route path="/providers" element={<Providers />} />
        <Route path="/channels" element={<Channels />} />
        <Route path="/skills" element={<Skills />} />
        <Route path="/usage" element={<Usage />} />
        <Route path="/tasks" element={<TaskBoard />} />
        <Route path="/logs" element={<LiveLogs />} />
        <Route path="/collaboration" element={<Collaboration />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
    </Routes>
  )
}
