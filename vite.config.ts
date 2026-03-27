import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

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
