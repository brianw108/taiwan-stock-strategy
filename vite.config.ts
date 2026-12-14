import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' 讓同一份產物可放在 GitHub Pages 子路徑或任何靜態主機
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
})
