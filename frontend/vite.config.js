import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // 允许通过环境变量 BASE_PATH 注入部署时的 basePath
  // 当未设置时默认使用 '/'
  base: (Object.prototype.hasOwnProperty.call(process.env, 'BASE_PATH') ? process.env.BASE_PATH : '/'),
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false
  }
})


