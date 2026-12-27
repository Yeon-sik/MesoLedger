import { profileResultSchema, resultSchema } from './equipment'
import {
  cachedLookup,
  clearLookups,
  lookupKey,
  rememberLookup,
  type Lookup,
  type Profile,
  type Equipment,
} from './nexonCache'
import { NexonClient, NexonError } from './nexonClient'
import { lookup } from './nexonLookup'

type Pending = { controller: AbortController; users: number; result: Promise<Profile | Equipment> }
const pending = new Map<string, Pending>()
let current: NexonClient | undefined
let connecting: NexonClient | undefined

export function nexonClient() {
  if (!current) throw new NexonError('개인 넥슨 API 키를 먼저 연결하세요.')
  return current
}

export function hasEquipmentPreview(name: string) {
  return !!current && !!cachedLookup(lookupKey({ name, dates: [], equipmentWindow: true }))
}

export function disconnectNexon() {
  connecting?.close()
  connecting = undefined
  current?.close()
  current = undefined
  for (const request of pending.values()) request.controller.abort()
  pending.clear()
  clearLookups()
}

export async function connectNexon(input: string, signal: AbortSignal) {
  const key = input.trim()
  if (!/^(?:live|dev|test)_[a-zA-Z0-9._~-]{16,512}$/.test(key))
    throw new NexonError('넥슨에서 발급한 메이플스토리 API 키 전체를 입력하세요.')
  signal.throwIfAborted()
  connecting?.close()
  const candidate = new NexonClient(key)
  connecting = candidate
  try {
    // The notice list validates the key without requesting any player's data.
    const payload = await candidate.get('notice', {}, signal)
    signal.throwIfAborted()
    candidate.signal.throwIfAborted()
    if (!payload || typeof payload !== 'object' || !('notice' in payload) || !Array.isArray(payload.notice))
      throw new NexonError('넥슨 공지 응답을 확인할 수 없습니다. 잠시 후 다시 시도하세요.')
    connecting = undefined
    disconnectNexon()
    current = candidate
  } catch (error) {
    candidate.close()
    if (connecting === candidate) connecting = undefined
    throw error
  }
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
  const client = nexonClient()
  const { name, dates, profileOnly, equipmentWindow } = body
  const payload = { name: name.trim(), dates: [...dates], profileOnly, equipmentWindow }
  const key = lookupKey(payload)
  const saved = cachedLookup(key)
  if (saved) return saved
  const existing = pending.get(key)
  if (existing) return join(key, existing, signal)

  const controller = new AbortController()
  const signalForLookup = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(profileOnly ? 20000 : 90000),
  ])
  const result = lookup(payload, client, signalForLookup)
    .then((value) => {
      signalForLookup.throwIfAborted()
      client.signal.throwIfAborted()
      const data = (profileOnly ? profileResultSchema : resultSchema).parse(value)
      rememberLookup(key, payload, data)
      return data
    })
    .catch((error) => {
      if (error instanceof NexonError) throw error
      if (error instanceof DOMException)
        throw new NexonError('넥슨 조회가 중단되었습니다. 다시 조회하세요.')
      throw new NexonError('넥슨 조회 결과의 형식을 확인할 수 없습니다.')
    })
    .finally(() => {
      if (pending.get(key)?.controller === controller) pending.delete(key)
    })
  const request = { controller, users: 0, result }
  pending.set(key, request)
  return join(key, request, signal)
}
