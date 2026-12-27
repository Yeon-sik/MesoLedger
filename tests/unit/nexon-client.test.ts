import { afterEach, expect, it, vi } from 'vitest'
import { NexonClient, type NexonPath } from '../../src/providers/nexonClient'
import { connectNexon, disconnectNexon, nexonClient, requestNexon } from '../../src/providers/nexon'

const key = 'live_' + 'synthetic-key'.repeat(5)
const replacement = 'dev_' + 'example'.repeat(10)
const signal = () => new AbortController().signal
const body = { name: '단풍', dates: [], profileOnly: true as const }
const gear = { name: '단풍', dates: [], equipmentWindow: true as const }
const basic = {
  character_name: '단풍',
  world_name: '스카니아',
  character_class: '모험가',
  character_level: 260,
}
const valid = (url: URL) => {
  const path = url.pathname.split('/').at(-1)!
  if (path === 'notice') return Response.json({ notice: [] })
  if (path === 'id') return Response.json({ ocid: 'private-id' })
  if (path === 'basic') return Response.json(basic)
  if (path === 'cashitem-equipment') return Response.json({ cash_item_equipment_base: [] })
  if (path === 'android-equipment') return Response.json({ android_name: null, android_icon: null })
  if (path === 'item-equipment') return Response.json({ item_equipment: [] })
  throw Error('unexpected API')
}

afterEach(() => {
  disconnectNexon()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('연결 전과 해제 후에는 조회하지 않고 키와 식별자를 저장 가능한 결과에 넣지 않는다', async () => {
  const request = vi.fn(async (url: URL, init: RequestInit) => {
    expect(url.origin).toBe('https://open.api.nexon.com')
    expect(url.href).not.toContain(key)
    expect(url.href).not.toContain('private-account')
    expect(init).toMatchObject({
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
      method: 'GET',
      headers: { 'x-nxopen-api-key': key },
    })
    return valid(url)
  })
  vi.stubGlobal('fetch', request)
  await expect(requestNexon(body, signal())).rejects.toThrow('먼저 연결')
  for (const input of ['', 'a', key + '\n' + key])
    await expect(connectNexon(input, signal())).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
  await connectNexon(' ' + key + ' ', signal())
  const query = { ...body, account: 'private-account' }
  const result = await requestNexon(query, signal())
  expect(JSON.stringify(result)).not.toMatch(/private|synthetic/)
  expect(JSON.stringify(nexonClient())).not.toContain(key)
  await requestNexon(query, signal())
  expect(request).toHaveBeenCalledTimes(3)
  const old = nexonClient()
  disconnectNexon()
  await expect(requestNexon(body, signal())).rejects.toThrow()
  await expect(old.get('notice')).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(3)
})

it('허용 목록 외 경로, 리디렉션과 응답 본문에 섞인 비밀을 차단한다', async () => {
  const request = vi.fn(async () => Response.json({ error: { message: key } }, { status: 403 }))
  const client = new NexonClient(key, request)
  for (const path of ['https://example.org', '../id', 'character/basic?name=x', 'constructor']) {
    await expect(client.get(path as NexonPath)).rejects.toThrow('지원하지 않는')
  }
  expect(request).not.toHaveBeenCalled()
  await expect(client.get('notice')).rejects.toThrow('조회 권한')
  await expect(client.get('notice')).rejects.not.toThrow(key)
})

it('키 교체를 검증하며 잘못된 키로 바꾸지 않고 성공하면 이전 결과를 폐기한다', async () => {
  const request = vi.fn(async (url: URL, init: RequestInit) => {
    if (new Headers(init.headers).get('x-nxopen-api-key')?.endsWith('wrong'))
      return Response.json({ message: key }, { status: 403 })
    return valid(url)
  })
  vi.stubGlobal('fetch', request)
  await connectNexon(key, signal())
  const initial = nexonClient()
  await requestNexon(body, signal())
  await expect(connectNexon(key + 'wrong', signal())).rejects.toThrow('권한')
  expect(nexonClient()).toBe(initial)
  await connectNexon(replacement, signal())
  expect(initial.signal.aborted).toBe(true)
  await requestNexon(body, signal())
  expect(request.mock.calls.filter(([url]) => url.pathname.endsWith('/id'))).toHaveLength(2)
  expect(request.mock.calls.at(-1)?.[1].headers).toEqual({ 'x-nxopen-api-key': replacement })
})

it('연결 도중 취소하거나 더 늦게 응답한 과거 시도가 현재 연결을 덮어쓰지 않는다', async () => {
  const first = Promise.withResolvers<Response>()
  const request = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockImplementation(async (url: URL) => valid(url))
  vi.stubGlobal('fetch', request)
  const pending = connectNexon(key, signal())
  await Promise.resolve()
  await connectNexon(replacement, signal())
  const current = nexonClient()
  first.resolve(Response.json({ notice: [] }))
  await expect(pending).rejects.toThrow()
  expect(nexonClient()).toBe(current)
  const cancelled = new AbortController()
  cancelled.abort()
  await expect(connectNexon(key, cancelled.signal)).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(2)
})

it('진행 중인 조회를 공유하고 연결을 끊으면 남은 요청과 타이머를 무효화한다', async () => {
  const gate = Promise.withResolvers<Response>()
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ notice: [] }))
    .mockReturnValueOnce(gate.promise)
  vi.stubGlobal('fetch', request)
  await connectNexon(key, signal())
  const first = new AbortController()
  const a = requestNexon(body, first.signal)
  const b = requestNexon(body, signal())
  first.abort()
  await expect(a).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(2)
  const wire = request.mock.calls[1][1].signal as AbortSignal
  expect(wire.aborted).toBe(false)
  disconnectNexon()
  expect(wire.aborted).toBe(true)
  gate.resolve(Response.json({ ocid: 'late-id' }))
  await expect(b).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(2)
})

it('미착용 안드로이드는 3분 캐시하고 조회 실패는 저장하지 않는다', async () => {
  vi.useFakeTimers()
  let androidCalls = 0
  const request = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith('/android-equipment') && ++androidCalls === 1)
      return new Response(null, { status: 502 })
    return valid(url)
  })
  vi.stubGlobal('fetch', request)
  await connectNexon(key, signal())
  for (let i = 0; i < 2; i++) {
    await vi.advanceTimersByTimeAsync(2000)
    const result = await requestNexon(gear, signal())
    expect(result.android).toBe(i === 0 ? undefined : null)
  }
  await vi.advanceTimersByTimeAsync(179999)
  expect((await requestNexon(gear, signal())).android).toBeNull()
  expect(androidCalls).toBe(2)
  await vi.advanceTimersByTimeAsync(1)
  await requestNexon(gear, signal())
  expect(androidCalls).toBe(3)
})

it('네트워크 오류, 429·503 재시도 대기 중 반복 조회를 보내지 않는다', async () => {
  vi.useFakeTimers()
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error(key))
    .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '17' } }))
    .mockResolvedValueOnce(
      new Response('', {
        status: 503,
        headers: { 'Retry-After': new Date(Date.now() + 62000).toUTCString() },
      }),
    )
    .mockImplementation(async (url: URL) => valid(url))
  const client = new NexonClient(key, request)
  await expect(client.get('id')).rejects.toThrow('15초')
  await expect(client.get('id')).rejects.not.toThrow(key)
  await vi.advanceTimersByTimeAsync(15000)
  await expect(client.get('id')).rejects.toThrow('17초')
  await expect(client.get('notice')).rejects.toThrow('한도')
  await vi.advanceTimersByTimeAsync(17000)
  await expect(client.get('notice')).rejects.toThrow('30초')
  await vi.advanceTimersByTimeAsync(30000)
  await expect(client.get('notice')).resolves.toEqual({ notice: [] })
  expect(request).toHaveBeenCalledTimes(4)
})

it('동시에 100건이 들어와도 초당 5회만 보내고 연결 해제 시 대기 중인 조회를 폐기한다', async () => {
  vi.useFakeTimers()
  const request = vi.fn(async () => Response.json({ notice: [] }))
  const client = new NexonClient(key, request)
  const tasks = Promise.allSettled(Array.from({ length: 100 }, () => client.get('notice')))
  await vi.advanceTimersByTimeAsync(1000)
  expect(request).toHaveBeenCalledTimes(5)
  await vi.advanceTimersByTimeAsync(50)
  expect(request).toHaveBeenCalledTimes(10)
  client.close()
  await vi.runAllTimersAsync()
  const results = await tasks
  expect(results.filter((x) => x.status === 'rejected')).toHaveLength(90)
  expect(request).toHaveBeenCalledTimes(10)
})
