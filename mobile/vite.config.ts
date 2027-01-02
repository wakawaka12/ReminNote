import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => {
  const isPublic = mode === 'public'
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, '../src/shared')
      }
    },
    define: isPublic
      ? {
          'import.meta.env.VITE_BGM_API_PROXY': JSON.stringify(''),
          'import.meta.env.VITE_BGM_WEB_PROXY': JSON.stringify(''),
          'import.meta.env.VITE_BGM_IMG_PROXY': JSON.stringify(''),
          'import.meta.env.VITE_BGM_SCHEDULE_MAP': JSON.stringify('')
        }
      : undefined,
    server: {
      fs: {
        allow: ['..']
      }
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: ['es2020', 'chrome87']
    }
  }
})
