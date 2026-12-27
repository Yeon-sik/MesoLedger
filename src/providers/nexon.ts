import { profileResultSchema, resultSchema } from './equipment'
import { publicRelay } from './nexonConfig'
import { challenge } from './turnstile'

type Lookup = { name: string; dates: string[]; profileOnly?: true; equipmentWindow?: true }
type Profile = ReturnType<typeof profileResultSchema.parse>
type Equipment = ReturnType<typeof resultSchema.parse>
type Pending = { controller: AbortController; users: number; result: Promise<Profile | Equipment> }
const pending = new Map<string, Pending>()
const cache = new Map<string, { expires: number; data: Profile | Equipment }>()
const unavailable = '넥슨 조회를 잠시 이용할 수 없습니다. 장부에는 직접 입력할 수 있습니다.'

function retryAfter(response: Response) {
  const seconds = Number(response.headers.get('Retry-After'))
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return '잠시 후'
  if (seconds <= 60) return seconds + '초 후'
  if (seconds <= 3600) return Math.ceil(seconds / 60) + '분 후'
  return Math.ceil(seconds / 3600) + '시간 후'
}

async function lookup(
  body: string,
  profileOnly: boolean,
  signal: AbortSignal,
  token?: string,
): Promise<Profile | Equipment> {
  const response = await fetch(publicRelay?.endpoint ?? 'http://127.0.0.1:4397/equipment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { 'X-Turnstile-Token': token }) },
    body,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(profileOnly ? 20000 : 90000)]),
  })
  if (publicRelay && response.status === 429)
    throw Error('넥슨 조회 한도에 도달했습니다. ' + retryAfter(response) + ' 다시 시도하세요.')
  if (publicRelay && response.status >= 500 && response.status !== 502) throw Error(unavailable)
  const json = await response.json()
  if (response.status === 403 && json?.code === 'TURNSTILE_REQUIRED') {
    if (!publicRelay?.turnstile || token !== undefined)
      throw Error('보안 확인을 완료할 수 없습니다. 다시 조회하세요.')
    const proof = await challenge(publicRelay.turnstile, signal)
    return lookup(body, profileOnly, signal, proof)
  }
  if (!response.ok) throw Error(typeof json?.error === 'string' ? json.error : unavailable)
  const result = (profileOnly ? profileResultSchema : resultSchema).safeParse(json)
  if (!result.success) throw Error('넥슨 조회 결과의 형식을 확인할 수 없습니다.')
  return result.data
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
  const key = JSON.stringify({ name: name.trim(), dates, profileOnly, equipmentWindow })
  if (!publicRelay) return lookup(key, !!profileOnly, signal)
  const saved = cache.get(key)
  if (saved && saved.expires > Date.now()) return saved.data
  const existing = pending.get(key)
  if (existing) return join(key, existing, signal)

  const controller = new AbortController()
  const result = lookup(key, !!profileOnly, controller.signal)
    .then((data) => {
      controller.signal.throwIfAborted()
      if (cache.size >= 8) cache.delete(cache.keys().next().value!)
      const expires = Date.now() + 60000
      cache.set(key, { data, expires })
      setTimeout(() => {
        if (cache.get(key)?.expires === expires) cache.delete(key)
      }, 60000)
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
