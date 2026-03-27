import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

/**
 * 开发服务器默认 18790；/api 与 /ws 转发到 SERVER_PORT（默认 18791）上的 Node 服务。
 * 生产构建不含此代理，部署时需网关或 Nginx 将 API/WS 指到后端。
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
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
