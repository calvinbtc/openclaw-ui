import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

/**
 * 开发服务器默认 18790；/api 与 /ws 转发到 SERVER_PORT（默认 18791）上的 Node 服务。
 * 生产构建不含此代理；当前推荐由后端检测 dist/ 后直接托管页面，或再交给 Nginx 反代。
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // 图表页已通过路由懒加载拆离；这里保留独立 recharts vendor chunk，
    // 并把告警阈值调到略高于其稳定体积，避免为进一步硬拆而引入循环 chunk。
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/')
          if (normalized.includes('/node_modules/recharts/')) {
            return 'vendor-recharts'
          }
          if (normalized.includes('/node_modules/recharts-scale/')) {
            return 'vendor-recharts'
          }
          if (normalized.includes('/node_modules/victory-vendor/')) {
            return 'vendor-recharts'
          }
          if (normalized.includes('/node_modules/d3-')) {
            return 'vendor-recharts'
          }
          if (normalized.includes('/node_modules/lucide-react/')) {
            return 'vendor-icons'
          }
        },
      },
    },
  },
  server: {
    port: 18790,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: 'http://localhost:18791',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:18791',
        ws: true,
      },
    },
  },
})
