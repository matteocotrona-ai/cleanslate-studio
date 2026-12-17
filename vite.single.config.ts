import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Single self-contained HTML (all JS/CSS inlined) -> dist-single/index.html
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  // relative URLs so the build works under a sub-path (GitHub Pages /cleanslate-studio/)
  base: './',
  build: {
    outDir: 'dist-single',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 100_000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
