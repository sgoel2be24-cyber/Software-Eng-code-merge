import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Dev server proxies /api to Person B's Express server when running in live mode.
// In mock mode nothing ever reaches the network, so the proxy is simply unused.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: { outDir: 'dist', sourcemap: true },
})
