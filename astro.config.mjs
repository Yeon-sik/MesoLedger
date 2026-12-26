import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwind from '@tailwindcss/vite'
import { copyFileSync, mkdirSync } from 'node:fs'

// Tesseract resolves language files by language code, including during local development.
mkdirSync('public/ocr', { recursive: true })
copyFileSync(
  'node_modules/@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz',
  'public/ocr/kor.traineddata.gz',
)

const site = process.env.SITE_URL || (process.env.CF_PAGES_URL ?? 'http://localhost:4321')
const base = process.env.BASE_PATH || '/'
if (!/^\/(?:[a-zA-Z0-9_-]+\/?)?$/.test(base) || new URL(site).origin !== site)
  throw Error('SITE_URL은 origin만, BASE_PATH는 / 또는 /저장소명/ 형식이어야 합니다.')
export default defineConfig({
  site,
  base,
  output: 'static',
  trailingSlash: 'always',
  integrations: [react()],
  vite: { plugins: [tailwind()] },
})
