import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/{data,.cache,server,scripts,tests,.venv}/**', '**/*.sqlite3*'] },
    proxy: { '/api': { target: 'http://127.0.0.1:4173', changeOrigin: false } },
  },
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // The browser build can ignore Next.js entry markers in Framer Motion.
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('"use client"')
          && /node_modules[/\\]framer-motion/.test(warning.id ?? '')) return
        warn(warning)
      },
    },
  },
})
