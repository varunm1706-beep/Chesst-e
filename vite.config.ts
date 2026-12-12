import { defineConfig } from 'vite'

export default defineConfig({
  server: { proxy: { '/api': 'http://127.0.0.1:4173' } },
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
