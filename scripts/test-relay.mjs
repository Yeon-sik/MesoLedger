import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Miniflare } from 'miniflare'

const origin = 'https://yeon-sik.github.io'
const endpoint = 'https://mesoledger-nexon.example.workers.dev/equipment'
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))
const rate = config.ratelimits.find(({ name }) => name === 'IP_LIMIT')
const [binding] = config.durable_objects.bindings
assert.ok(config.migrations.some((migration) => migration.new_sqlite_classes?.includes(binding.class_name)))
const calls = []
const code = readFileSync('.wrangler/test/index.js', 'utf8')
const mf = new Miniflare({
  cf: false,
  enableDevRegistry: false,
  telemetry: { enabled: false },
  workers: [
    {
      config: {
        name: config.name,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        manifest: {
          mainModule: 'index.js',
          modules: { 'index.js': { type: 'esm', contents: code } },
        },
        env: {
          [binding.name]: { type: 'durable-object', worker: config.name, exportName: binding.class_name },
          [rate.name]: { type: 'rate-limit', namespace: rate.namespace_id, simple: rate.simple },
          NEXON_API_KEY: { type: 'text', value: 'nexon-test-secret' },
          TURNSTILE_SECRET_KEY: { type: 'text', value: 'turnstile-test-secret' },
        },
        exports: { [binding.class_name]: { type: 'durable-object', storage: 'sqlite' } },
      },
      dev: {
        stripCfConnectingIp: false,
        outboundService: { type: 'fetcher', handler: mockUpstream },
      },
    },
  ],
})

async function mockUpstream(request) {
  const url = new URL(request.url)
  calls.push(url.pathname)
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    assert.equal(request.method, 'POST')
    assert.equal(request.headers.has('x-nxopen-api-key'), false)
    const params = new URLSearchParams(await request.text())
    assert.equal(params.get('secret'), 'turnstile-test-secret')
    const hostname = params.get('response') === 'valid' ? 'yeon-sik.github.io' : 'invalid.example'
    return Response.json({ success: true, hostname, action: 'nexon_lookup' })
  }
  assert.equal(url.origin, 'https://open.api.nexon.com')
  assert.equal(request.headers.get('x-nxopen-api-key'), 'nexon-test-secret')
  if (url.pathname === '/maplestory/v1/id') {
    assert.equal(url.searchParams.get('character_name'), '단풍')
    // Force simultaneous requests to overlap on the uncached result.
    await new Promise((resolve) => setTimeout(resolve, 75))
    return Response.json({ ocid: 'test-ocid' })
  }
  assert.equal(url.pathname, '/maplestory/v1/character/basic')
  assert.equal(url.searchParams.get('ocid'), 'test-ocid')
  return Response.json({
    character_name: '단풍',
    world_name: '루나',
    character_class: '비숍',
    character_level: 275,
    character_guild_name: 'private',
  })
}

const headers = {
  'Content-Type': 'application/json',
  Origin: origin,
  'CF-Connecting-IP': '203.0.113.11',
}
const profile = { name: '단풍', dates: [], profileOnly: true }
function lookup(extra = {}) {
  return mf.dispatchFetch(endpoint, {
    method: 'POST',
    headers: { ...headers, ...extra },
    body: JSON.stringify(profile),
  })
}

async function checkProfile(response) {
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('access-control-allow-origin'), origin)
  assert.deepEqual(await response.json(), {
    profile: { name: '단풍', world: '루나', job: '비숍', level: 275 },
  })
}

try {
  const health = await mf.dispatchFetch(new URL('/health', endpoint).href)
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { ready: true })
  const preflight = await mf.dispatchFetch(endpoint, {
    method: 'OPTIONS',
    headers: { ...headers, 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
  assert.match(preflight.headers.get('access-control-allow-headers'), /x-turnstile-token/i)
  const forbidden = await lookup({ Origin: 'https://invalid.example' })
  assert.equal(forbidden.status, 403)
  assert.equal(forbidden.headers.has('access-control-allow-origin'), false)
  for (const body of [
    JSON.stringify({ ...profile, url: 'https://invalid.example' }),
    JSON.stringify(profile).padEnd(1025),
  ]) {
    const invalid = await mf.dispatchFetch(endpoint, {
      method: 'POST',
      headers: { ...headers, 'CF-Connecting-IP': '203.0.113.13' },
      body,
    })
    assert.equal(invalid.status, 400)
  }
  assert.deepEqual(calls, [])

  await Promise.all(Array.from({ length: 4 }, () => lookup().then(checkProfile)))
  await checkProfile(await lookup())
  const profileCalls = ['/maplestory/v1/id', '/maplestory/v1/character/basic']
  assert.deepEqual(calls, profileCalls)

  const challenge = await lookup()
  assert.equal(challenge.status, 403)
  assert.equal((await challenge.json()).code, 'TURNSTILE_REQUIRED')
  assert.equal((await lookup({ 'X-Turnstile-Token': 'wrong-host' })).status, 403)
  await checkProfile(await lookup({ 'X-Turnstile-Token': 'valid' }))
  for (let attempt = 9; attempt <= 20; attempt++) {
    assert.equal((await lookup()).status, 403)
  }
  const limited = await lookup()
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) > 0)
  await checkProfile(await lookup({ 'CF-Connecting-IP': '203.0.113.12' }))
  assert.deepEqual(calls, [...profileCalls, '/turnstile/v0/siteverify', '/turnstile/v0/siteverify'])
  console.log('Relay passed: CORS, duplicate requests, caching, Turnstile, per-IP throttling')
} finally {
  await mf.dispose()
}
