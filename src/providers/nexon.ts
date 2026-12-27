import { profileResultSchema, resultSchema } from './equipment'
import {
  cachedLookup,
  lookupKey,
  rememberLookup,
  type Lookup,
  type Profile,
  type Equipment,
} from './nexonCache'
import { publicRelay } from './nexonConfig'
import { challenge } from './turnstile'

type Pending = { controller: AbortController; users: number; result: Promise<Profile | Equipment> }
const pending = new Map<string, Pending>()
const unavailable = '넥슨 조회를 잠시 이용할 수 없습니다. 장부에는 직접 입력할 수 있습니다.'
let cooldown = { until: 0, message: '' }
let recent: number[] = []

function retryAfter(seconds: number) {
  if (seconds <= 60) return seconds + '초 후'
  if (seconds <= 3600) return Math.ceil(seconds / 60) + '분 후'
  return Math.ceil(seconds / 3600) + '시간 후'
}

function pause(response?: Response) {
  const now = Date.now()
  const limited = response?.status === 429
  const value = response?.headers.get('Retry-After')?.trim() ?? ''
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  const fallback = limited ? 60000 : 15000
  const until = now + (Number.isSafeInteger(delay) && delay > 0 ? Math.min(delay, 86400000) : fallback)
  // Concurrent replies cannot shorten an existing pause.
  if (until > cooldown.until)
    cooldown = { until, message: limited ? '넥슨 조회 한도에 도달했습니다.' : unavailable }
  throwCooldown(now)
}

function throwCooldown(now: number) {
  if (cooldown.until > now) {
    const wait = retryAfter(Math.ceil((cooldown.until - now) / 1000))
    throw Error(cooldown.message + ' ' + wait + ' 다시 시도하세요.')
  }
}

// Mirror the relay's minute limit before sending anything, including a challenge retry.
function checkCapacity() {
  const now = Date.now()
  throwCooldown(now)
  recent = recent.filter((time) => time > now - 60000)
  if (recent.length >= 20) {
    cooldown = { until: recent[0] + 60000, message: '넥슨 조회 한도에 도달했습니다.' }
    throwCooldown(now)
  }
}

async function lookup(
  query: Lookup,
  signal: AbortSignal,
  token?: string,
): Promise<{ data: Profile | Equipment; remaining: number }> {
  if (publicRelay) {
    checkCapacity()
    recent.push(Date.now())
  }
  const { profileOnly } = query
  const response = await fetch(publicRelay?.endpoint ?? 'http://127.0.0.1:4397/equipment', {
    method: 'POST',
    // Keep the hosted POST CORS-safelisted even when retrying with a Turnstile proof.
    headers: { 'Content-Type': publicRelay ? 'text/plain;charset=UTF-8' : 'application/json' },
    body: JSON.stringify({ ...query, turnstileToken: token }),
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(profileOnly ? 20000 : 90000)]),
  }).catch((error) => {
    // A Cloudflare edge error without CORS headers looks like a network failure.
    if (publicRelay && !signal.aborted) pause()
    throw error
  })
  if (publicRelay && (response.status === 429 || (response.status >= 500 && response.status !== 502)))
    pause(response)
  const json = await response.json()
  if (response.status === 403 && json?.code === 'TURNSTILE_REQUIRED') {
    if (!publicRelay?.turnstile || token !== undefined)
      throw Error('보안 확인을 완료할 수 없습니다. 다시 조회하세요.')
    // Skip the prompt if a retry would already exceed the local limit.
    checkCapacity()
    const proof = await challenge(publicRelay.turnstile, signal)
    return lookup(query, signal, proof)
  }
  if (!response.ok) throw Error(typeof json?.error === 'string' ? json.error : unavailable)
  const result = (profileOnly ? profileResultSchema : resultSchema).safeParse(json)
  if (!result.success) throw Error('넥슨 조회 결과의 형식을 확인할 수 없습니다.')
  const remaining = Number(response.headers.get('X-Lookup-TTL') ?? (profileOnly ? 300 : 90))
  return { data: result.data, remaining }
}

// Keep one request alive until the last view waiting for it closes.
async function join(key: string, request: Pending, signal: AbortSignal) {
  request.users++
  let aborted!: () => void
  try {
    const cancellation = new Promise<never>((_, reject) => {
      aborted = () => reject(signal.reason)
      signal.addEventListener('abort', aborted, { once: true })
    })
    return await Promise.race([request.result, cancellation])
  } finally {
    signal.removeEventListener('abort', aborted)
    if (--request.users === 0 && pending.get(key) === request) {
      pending.delete(key)
      request.controller.abort()
    }
  }
}

export function requestNexon(body: Lookup & { profileOnly: true }, signal: AbortSignal): Promise<Profile>
export function requestNexon(
  body: Lookup & { profileOnly?: never },
  signal: AbortSignal,
): Promise<Equipment>
export async function requestNexon(body: Lookup, signal: AbortSignal): Promise<Profile | Equipment> {
  signal.throwIfAborted()
  // Explicit fields only. Account labels, ledger IDs and transaction details never enter this payload.
  const { name, dates, profileOnly, equipmentWindow } = body
  const payload = { name: name.trim(), dates: [...dates], profileOnly, equipmentWindow }
  if (!publicRelay) return (await lookup(payload, signal)).data
  const key = lookupKey(payload)
  const saved = cachedLookup(key)
  if (saved) return saved
  const existing = pending.get(key)
  if (existing) return join(key, existing, signal)

  const controller = new AbortController()
  const result = lookup(payload, controller.signal)
    .then(({ data, remaining }) => {
      controller.signal.throwIfAborted()
      rememberLookup(key, payload, data, remaining)
      return data
    })
    .catch((error) => {
      if (error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException)
        throw Error(unavailable)
      throw error
    })
    .finally(() => {
      if (pending.get(key)?.controller === controller) pending.delete(key)
    })
  const request = { controller, users: 0, result }
  pending.set(key, request)
  return join(key, request, signal)
}
