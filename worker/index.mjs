import { lookup, parseQuery, ApiError, NexonLimitError } from '../scripts/nexon-lookup.mjs'
import { Budget } from './budget.mjs'
import { LookupCache, RateError, Visitors, verifyToken } from './guard.mjs'

const host = 'yeon-sik.github.io'
const origin = 'https://' + host
const cors = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'Content-Type, X-Turnstile-Token',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Max-Age': '7200',
  'Access-Control-Expose-Headers': 'Retry-After, X-Lookup-TTL',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}
const reply = (body, status = 200, extra = {}) =>
  Response.json(body, { status, headers: { ...cors, ...extra } })
const unavailable = () => reply({ error: '넥슨 조회를 잠시 사용할 수 없습니다.' }, 503)
const limited = (seconds = 60) =>
  reply({ error: '조회 한도에 도달했습니다. 잠시 후 다시 시도하세요.' }, 429, {
    'Retry-After': String(seconds),
  })

async function readQuery(request) {
  const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  // Hosted browsers send a CORS-safelisted POST. Keep the JSON/header format for older pages.
  const plain = type === 'text/plain'
  if (!plain && type !== 'application/json') throw Error()
  const maximum = plain ? 1024 + 2048 : 1024
  if (Number(request.headers.get('Content-Length')) > maximum) throw Error()
  const reader = request.body.getReader()
  const buffer = new Uint8Array(maximum)
  let n = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (n + value.length > buffer.length) {
      await reader.cancel()
      throw Error()
    }
    buffer.set(value, n)
    n += value.length
  }
  const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, n)))
  let token = request.headers.get('X-Turnstile-Token') ?? ''
  if (plain) {
    if (request.headers.has('X-Turnstile-Token')) throw Error()
    token = Object.hasOwn(body, 'turnstileToken') ? body.turnstileToken : ''
    delete body.turnstileToken
    if (typeof token !== 'string' || n - token.length > 1024) throw Error()
  }
  if (token.length > 2048) throw Error()
  const query = parseQuery(body)
  if (!/^[가-힣A-Za-z0-9]{1,12}$/u.test(query.name)) throw Error()
  return { query, token }
}

export default {
  async fetch(request, env) {
    const { pathname, search } = new URL(request.url)
    const ready = Boolean(env.NEXON_API_KEY && env.TURNSTILE_SECRET_KEY && env.IP_LIMIT && env.RELAY)
    if (pathname !== '/equipment' || search) return new Response(null, { status: 404 })
    if (request.method === 'GET') return reply({ ready }, ready ? 200 : 503)
    const mode = request.headers.get('Sec-Fetch-Mode')
    if (request.headers.get('Origin') !== origin || (mode && mode !== 'cors')) {
      return new Response(null, { status: 403 })
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method !== 'POST') return reply({ error: '잘못된 요청입니다.' }, 405)
    const ip = request.headers.get('CF-Connecting-IP')
    if (!ip || !ready) return unavailable()
    try {
      if (!(await env.IP_LIMIT.limit({ key: ip })).success) return limited()
      const input = await readQuery(request).catch(() => null)
      if (!input) return reply({ error: '닉네임과 조회 날짜를 확인하세요.' }, 400)
      const { query, token } = input
      const visitor = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
      const relay = env.RELAY.get(env.RELAY.idFromName('global-v1'))
      return await relay.fetch('https://internal/lookup', {
        method: 'POST',
        body: JSON.stringify({ visitor: [...new Uint8Array(visitor)].join('.'), query, token }),
      })
    } catch {
      // Never fall back to an unmetered Nexon request if a binding or quota is unavailable.
      return unavailable()
    }
  },
}

export class NexonRelay {
  constructor(ctx, env) {
    this.env = env
    this.budget = new Budget(ctx.storage, { perSecond: 20, perDay: 50000 })
    this.cache = new LookupCache()
    this.visitors = new Visitors()
  }

  async fetch(request) {
    try {
      const { visitor, query, token } = await request.json()
      if (
        this.visitors.challengeRequired(visitor) &&
        !(await verifyToken(this.env.TURNSTILE_SECRET_KEY, token, host))
      ) {
        return reply({ code: 'TURNSTILE_REQUIRED', error: '자동 요청 방지 확인이 필요합니다.' }, 403)
      }
      const send = (url, init) => {
        const decision = this.budget.reserve(1)
        if (!decision.allowed) throw new RateError(decision.retryAfter)
        return fetch(url, init)
      }
      const cache = this.cache.forRequest()
      const data = await lookup(query, this.env.NEXON_API_KEY, send, undefined, cache)
      return reply(data, 200, { 'X-Lookup-TTL': String(cache.secondsLeft()) })
    } catch (error) {
      if (error instanceof NexonLimitError) return limited(error.retryAfter)
      if (error instanceof ApiError)
        return reply({ error: '넥슨 조회에 실패했습니다. 닉네임과 공개 여부를 확인하세요.' }, 502)
      return unavailable()
    }
  }
}
