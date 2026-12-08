import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const normalizeBasePath = (rawBase?: string): string => {
  const trimmed = (rawBase || '').trim()
  if (!trimmed || trimmed === '/') return '/'
  if (trimmed === './' || trimmed === '.') return './'
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`
}

/**
 * When a non-root base path (e.g. /subpath/) is configured from .env, Vite emits
 * built files at the root of `outDir` while referencing `/subpath/assets/...` in HTML.
 * Mirroring the bundle under `outDir/<subpath>/` ensures static hosts (Vercel, Nginx, etc.)
 * serve real JS/CSS/media files with proper MIME types at both `/` and `/subpath/`.
 */
const mirrorAssetsToBaseSubpath = (): Plugin => {
  let projectRoot = process.cwd()
  let outDir = 'dist'
  let resolvedBase = '/'

  return {
    name: 'mirror-assets-to-base-subpath',
    apply: 'build',
    configResolved(config) {
      projectRoot = config.root
      outDir = config.build.outDir
      resolvedBase = config.base
    },
    closeBundle() {
      const cleanSubpath = resolvedBase.replace(/^\/+|\/+$/g, '')
      if (!cleanSubpath || cleanSubpath === '.' || /^https?:\/\//i.test(resolvedBase)) {
        return
      }

      const rootOutDir = path.resolve(projectRoot, outDir)
      const subpathDir = path.join(rootOutDir, cleanSubpath)
      const topSegment = cleanSubpath.split('/')[0]

      const entries = fs.readdirSync(rootOutDir, { withFileTypes: true })
      fs.mkdirSync(subpathDir, { recursive: true })

      for (const entry of entries) {
        if (entry.name === topSegment) continue
        const src = path.join(rootOutDir, entry.name)
        const dest = path.join(subpathDir, entry.name)
        fs.cpSync(src, dest, { recursive: true })
      }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    base: normalizeBasePath(env.VITE_BASE_PATH),
    plugins: [react(), mirrorAssetsToBaseSubpath()],
    server: {
      port: env.VITE_PORT ? Number(env.VITE_PORT) : undefined,
      host: true,
    },
  }
})
