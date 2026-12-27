import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { checkRoute, relayModes } from './guard-relay.mjs'

// Never read .env.local here. Its NEXON_API_KEY belongs to the loopback relay.
const repo = 'Yeon-sik/MesoLedger'
const host = 'yeon-sik.github.io'
const name = 'mesoledger-nexon'
const mode = process.argv[2] ?? '--prepare'
if (!['--prepare', '--activate', '--key', ...relayModes].includes(mode)) throw Error('Unknown setup mode')
const cli = 'node_modules/wrangler/bin/wrangler.js'
const env = {
  ...process.env,
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_WRITE_LOGS: 'false',
  WRANGLER_HIDE_BANNER: 'true',
  NO_COLOR: '1',
}
delete env.NEXON_API_KEY
delete env.NEXON_SERVICE_API_KEY

function run(exe, args, step, input) {
  // Neither stdout nor stderr of credential commands may be printed, even on failure.
  const result = spawnSync(exe, args, { env, encoding: 'utf8', input, windowsHide: true })
  if (result.status !== 0) throw Error(step + ' 실패. CLI 로그인 및 권한을 확인하세요.')
  return result.stdout.trim()
}
function wrangler(args, input) {
  return run(process.execPath, [cli, ...args], 'wrangler ' + args.slice(0, 2).join(' '), input)
}
function json(args) {
  const raw = wrangler([...args, '--json'])
  try {
    return JSON.parse(raw)
  } catch {
    throw Error('Wrangler JSON 응답을 해석할 수 없습니다.')
  }
}
function gh(args) {
  return run('gh', [...args, '--repo', repo], 'gh ' + args.slice(0, 2).join(' '))
}
const user = json(['whoami'])
if (!user.loggedIn || user.accounts?.length !== 1) throw Error('Cloudflare 계정 하나로 로그인하세요.')
if (relayModes.includes(mode)) {
  // Run locally with Wrangler. Never copy account-level credentials to the Worker or Pages.
  do {
    const token = json(['auth', 'token']).token
    const result = await checkRoute(mode, user.accounts[0].id, token)
    console.log(new Date().toISOString(), name, result)
    if (mode !== '--guard' || !result.enabled) break
    await sleep(60000)
  } while (true)
  process.exit(0)
}
const list = json(['turnstile', 'widget', 'list'])
const match = list.find((item) => item.name === name)
if (mode !== '--prepare' && !match) throw Error('먼저 npm run relay:setup을 실행하세요.')
const widget = match
  ? json(['turnstile', 'widget', 'get', match.sitekey])
  : json(['turnstile', 'widget', 'create', name, '--domain', host, '--mode', 'managed'])
if (
  !widget.sitekey ||
  !widget.secret ||
  widget.domains?.length !== 1 ||
  widget.domains[0] !== host ||
  widget.mode !== 'managed'
)
  throw Error('Turnstile 위젯 설정을 확인하세요.')

if (mode === '--prepare') {
  const version = wrangler(['deploy'])
  if (!version.includes('https://' + name + '.')) throw Error('workers.dev 배포 주소를 확인하세요.')
  wrangler(['secret', 'bulk'], JSON.stringify({ TURNSTILE_SECRET_KEY: widget.secret }))
  console.log('중계 서버와 Turnstile 설정 완료. 서비스 키를 등록하기 전까지 조회가 차단됩니다.')
} else if (mode === '--key') {
  if (!process.stdin.isTTY) throw Error('서비스 키는 대화형 터미널에만 입력하세요.')
  const result = spawnSync(process.execPath, [cli, 'secret', 'put', 'NEXON_API_KEY'], {
    env,
    stdio: 'inherit',
  })
  if (result.status !== 0) throw Error('서비스 키 등록 실패')
}

// Derive the URL from the authenticated account, never from a user-supplied redirect.
const cf = await fetch(
  'https://api.cloudflare.com/client/v4/accounts/' + user.accounts[0].id + '/workers/subdomain',
  {
    headers: { Authorization: 'Bearer ' + json(['auth', 'token']).token },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  },
)
const domain = (await cf.json()).result?.subdomain
if (!cf.ok || !domain || !/^[a-z0-9-]+$/.test(domain)) throw Error('workers.dev 도메인을 확인하세요.')
const base = 'https://' + name + '.' + domain + '.workers.dev'
const endpoint = base + '/equipment'
let status
for (let i = 0; i < 10; i++) {
  if (i) await sleep(3000)
  status = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(8000) })
    .then((response) => response.json())
    .catch(() => null)
  if (status?.ready || (mode === '--prepare' && status?.ready === false)) break
}
console.log(endpoint, status?.ready ? 'READY' : 'NOT READY')
if (typeof status?.ready !== 'boolean') throw Error('배포 상태를 확인할 수 없습니다.')
if (mode !== '--prepare') {
  if (!status.ready) throw Error('넥슨 서비스 키와 Turnstile 비밀키를 확인하세요.')
  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { Origin: 'https://' + host, 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ name: '팡이요', profileOnly: true, dates: [] }),
  })
  if (!res.ok || !(await res.json()).profile?.name)
    throw Error('넥슨 프로필 실조회 실패. HTTP ' + res.status)
  gh(['variable', 'set', 'PUBLIC_TURNSTILE_SITE_KEY', '--body', widget.sitekey])
  gh(['variable', 'set', 'PUBLIC_NEXON_RELAY_URL', '--body', endpoint])
  console.log('넥슨 실조회 및 GitHub 공개 변수 설정 완료. 다음 Pages 빌드부터 적용됩니다.')
}
