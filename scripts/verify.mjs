import { readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { authorizedPublisher } from '../src/providers/ads.ts'
import { relayConfig } from '../src/providers/nexonConfig.ts'
import { loadEnv } from 'vite'
import { join, relative, sep } from 'node:path'
const root = 'dist'
const env = loadEnv('production', process.cwd(), 'PUBLIC_')
const relay = relayConfig(env.PUBLIC_NEXON_RELAY_URL, env.PUBLIC_TURNSTILE_SITE_KEY)
const endpoint = relay?.endpoint ?? 'http://127.0.0.1:4397/equipment'
const publisher = authorizedPublisher(
  {
    enabled: process.env.ADS_ENABLED === 'true',
    publisher: process.env.ADS_PUBLISHER_ID || '',
    productionOrigin: process.env.ADS_PRODUCTION_ORIGIN || '',
  },
  process.env.SITE_URL || '',
  process.env.BASE_PATH || '/',
)
if (publisher)
  writeFileSync(join(root, 'ads.txt'), 'google.com, ' + publisher + ', DIRECT, f08c47fec0942fa0\n')
const files = readdirSync(root, { recursive: true }).map((f) => join(root, f))
for (const file of files.filter((f) => /\.(?:m?js|html|css)$/i.test(f))) {
  const text = readFileSync(file, 'utf8')
  // The upstream inline WebAssembly contains a token-like base64 substring.
  // Only the exact unmodified tesseract.js-core 6.1.2 artifact is exempt.
  if (
    file.includes('tesseract-core-lstm.wasm.') &&
    createHash('sha256').update(text).digest('hex') ===
      '775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687'
  )
    continue
  if (
    /-----BEGIN (?:RSA )?PRIVATE KEY|github_pat_[A-Za-z0-9_]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[A-Z0-9]{16}|sk-[a-zA-Z0-9_-]{25,}|x-nxopen-api-key/i.test(
      text,
    )
  )
    throw Error('잠재적 비밀키 발견 ' + file)
  if (file.endsWith('.html')) {
    const app = relative(root, file).startsWith('app' + sep)
    const connect = app ? ' ' + endpoint : ''
    const challenge = app && relay?.turnstile ? ' https://challenges.cloudflare.com' : ''
    const hashes = [...text.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
      ([, script]) =>
        "'sha256-" + createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64') + "'",
    )
    const policy =
      `default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; connect-src 'self'${connect}; img-src 'self' data: https://open.api.nexon.com/static/maplestory/item/icon/ https://open.api.nexon.com/static/maplestory/character/look/; style-src 'self' 'unsafe-inline'; frame-src 'self'${challenge}; script-src 'self'${challenge} ` +
      hashes.join(' ')
    writeFileSync(
      file,
      text.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'),
    )
    const base = (process.env.BASE_PATH || '/').replace(/\/?$/, '/')
    for (const [, url] of text.matchAll(/(?:href|src)="(\/[^"?#]*)/g)) {
      if (
        !url.startsWith(base) ||
        !existsSync(join(root, url.slice(base.length), url.endsWith('/') ? 'index.html' : ''))
      )
        throw Error(relative(root, file) + ' 경로 오류 ' + url)
    }
  }
}
console.log('정적 링크, 파일 및 알려진 비밀키 패턴 검사 통과')
