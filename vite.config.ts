import { cpSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { codexBridge } from './server/bridge.ts'

// Serve the same local font and image decoders in development and production.
const assetDir = 'public/pdfjs'
mkdirSync(assetDir, { recursive: true })
for (const name of ['LICENSE', 'LICENSE.pdfium']) {
  cpSync('node_modules/@embedpdf/pdfium/' + name, assetDir + '/embedpdf-' + name + '.txt')
}
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) {
  cpSync('node_modules/pdfjs-dist/' + name, assetDir + '/' + name, { recursive: true, force: true })
}
export default defineConfig({
  base: './',
  plugins: [react(), codexBridge()],
  build: {
    target: 'esnext',
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'pdfjs', test: /pdfjs-dist/ }] } } },
  },
  test: { include: ['tests/**/*.test.ts'] },
})
