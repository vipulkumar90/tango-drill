/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1300, // dict chunk is lazy-loaded
    assetsInlineLimit: 8192, // the ink frames travel inside the CSS, so they are there offline
  },
  base: './',
  test: { environment: 'jsdom', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
})
