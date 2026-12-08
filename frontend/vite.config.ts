import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const normalizeBasePath = (rawBase?: string): string => {
  const trimmed = (rawBase || '').trim()
  if (!trimmed || trimmed === '/') return '/'
  if (trimmed === './' || trimmed === '.') return './'
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    base: normalizeBasePath(env.VITE_BASE_PATH),
    plugins: [react()],
    server: {
      port: env.VITE_PORT ? Number(env.VITE_PORT) : undefined,
      host: true,
    },
  }
})
