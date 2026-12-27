import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { relayConfig } from '../../src/providers/nexonConfig'

const endpoint = 'https://mesoledger-nexon.test.workers.dev/equipment'
const profile = { name: '단풍', world: '루나', job: '비숍', level: 275 }
const query = { name: profile.name, dates: [], profileOnly: true } as const
const profileQuery = () => ({ ...query, dates: [] })
const response = () => Response.json({ profile, frames: [{ day: '', items: [] }] })

beforeEach(() => {
  vi.stubEnv('PUBLIC_NEXON_RELAY_URL', endpoint)
  vi.stubEnv('PUBLIC_TURNSTILE_SITE_KEY', '')
  vi.resetModules()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('허용된 공개 URL만 CSP와 브라우저에 사용한다', () => {
  expect(relayConfig()).toBeNull()
  expect(relayConfig(endpoint, 'public_key')).toEqual({ endpoint, turnstile: 'public_key' })
  for (const url of [
    'http://test.com/equipment',
    'https://user@test.com/equipment',
    endpoint + '?value=1',
    endpoint + "'; script-src *",
    endpoint + '/other',
  ])
    expect(() => relayConfig(url)).toThrow()
  expect(() => relayConfig('', 'public_key')).toThrow()
})

it('동일한 진행 중 요청을 합치고 마지막 대기자가 취소할 때만 요청을 중단한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  let finish!: (response: Response) => void
  const fetch = vi.fn(
    (_url: string, _options: RequestInit) =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const first = new AbortController()
  const last = new AbortController()
  const a = requestNexon(profileQuery(), first.signal)
  const b = requestNexon(profileQuery(), last.signal)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toBe(endpoint)
  first.abort()
  await expect(a).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false)
  finish(response())
  await expect(b).resolves.toEqual({ profile })
  const other = requestNexon({ ...profileQuery(), name: '눈꽃' }, last.signal)
  last.abort()
  await expect(other).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch.mock.calls[1][1].signal?.aborted).toBe(true)
  finish(response())
})

it('TTL 헤더가 없을 때 프로필은 5분 재사용하고 장부 데이터는 요청에서 제외한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi.fn(() => Promise.resolve(response()))
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  const body = { ...profileQuery(), alias: '내 계정', memo: '개인 메모' }
  await requestNexon(body, signal)
  expect(fetch).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(query),
      credentials: 'omit',
      redirect: 'error',
    }),
  )
  vi.advanceTimersByTime(299999)
  await requestNexon(profileQuery(), signal)
  expect(fetch).toHaveBeenCalledTimes(1)
  await requestNexon({ name: profile.name, dates: [], equipmentWindow: true }, signal)
  await requestNexon({ name: profile.name, dates: [] }, signal)
  await requestNexon({ name: profile.name, dates: ['2026-01-01'] }, signal)
  expect(fetch).toHaveBeenCalledTimes(4)
  vi.advanceTimersByTime(1)
  await requestNexon(profileQuery(), signal)
  expect(fetch).toHaveBeenCalledTimes(5)
})

it('한 화면에서 서로 다른 조회 100건을 동시에 요청해도 분당 최대 20건만 전송한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi.fn(async () => response())
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  const requests = Array.from({ length: 100 }, (_, i) =>
    requestNexon({ ...profileQuery(), name: '단풍' + i }, signal),
  )
  const results = await Promise.allSettled(requests)
  expect(results.filter((entry) => entry.status === 'rejected')).toHaveLength(80)
  expect(fetch).toHaveBeenCalledTimes(20)
  vi.advanceTimersByTime(60000)
  await requestNexon(profileQuery(), signal)
  expect(fetch).toHaveBeenCalledTimes(21)
})

it('CORS 응답이 없는 연결 장애는 잠시 대기하고 취소한 요청은 대기를 유발하지 않는다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    )
    .mockRejectedValueOnce(TypeError())
    .mockResolvedValueOnce(response())
  vi.stubGlobal('fetch', fetch)
  const first = new AbortController()
  const pending = requestNexon(profileQuery(), first.signal)
  first.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  const signal = new AbortController().signal
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('15초')
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('15초')
  expect(fetch).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(15000)
  await expect(requestNexon(profileQuery(), signal)).resolves.toEqual({ profile })
})

it('인증할 여유가 없는 20번째 응답에는 인증창을 띄우지 않는다', async () => {
  vi.stubEnv('PUBLIC_TURNSTILE_SITE_KEY', 'public_key')
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi.fn(async () => response())
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  for (let i = 0; i < 19; i++) await requestNexon({ ...profileQuery(), name: '단풍' + i }, signal)
  fetch.mockResolvedValueOnce(Response.json({ code: 'TURNSTILE_REQUIRED' }, { status: 403 }))
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('조회 한도')
  expect(fetch).toHaveBeenCalledTimes(20)
})

it('429·503 대기 중에는 다른 닉네임도 요청하지 않고, 시간이 지나면 다시 조회한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '17' } }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockResolvedValueOnce(response())
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('17초')
  vi.advanceTimersByTime(16500)
  await expect(requestNexon({ name: '눈꽃', dates: [] }, signal)).rejects.toThrow('1초')
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(500)
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('형식')
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('직접 입력')
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('15초')
  expect(fetch).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(15000)
  await expect(requestNexon(profileQuery(), signal)).resolves.toEqual({ profile })
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('장비창의 치장·안드로이드 부분 실패는 다시 조회하고 완전한 응답과 프로필만 재사용한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const frames = [{ day: '', items: [] }]
  const basic = { ...profile, image: 'avatar' }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ profile: basic, frames, cash: [] }))
    .mockResolvedValueOnce(Response.json({ profile: basic, frames, android: null }))
    .mockImplementation(() =>
      Promise.resolve(Response.json({ profile: basic, frames, cash: [], android: null })),
    )
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  const window = { name: profile.name, dates: [], equipmentWindow: true as const }
  await expect(requestNexon(window, signal)).resolves.toMatchObject({ cash: [] })
  await expect(requestNexon(window, signal)).resolves.toMatchObject({ android: null })
  await expect(requestNexon(window, signal)).resolves.toMatchObject({ cash: [], android: null })
  vi.advanceTimersByTime(89999)
  await requestNexon(window, signal)
  await expect(requestNexon(profileQuery(), signal)).resolves.toEqual({ profile })
  expect(fetch).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(1)
  await requestNexon(window, signal)
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('과거 누락 일자는 재시도하고 날짜 순서만 다른 비교는 현재 장비 유효 기간 안에서 공유한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const dates = ['2026-01-02', '2026-01-01']
  const frames = ['', ...dates].map((day) => ({ day, items: [] }))
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ profile, frames: [frames[0], frames[1], { day: dates[1], items: null }] }),
    )
    .mockImplementation(() =>
      Promise.resolve(Response.json({ profile, frames }, { headers: { 'X-Lookup-TTL': '2' } })),
    )
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  const comparison = { name: profile.name, dates }
  await requestNexon(comparison, signal)
  await requestNexon(comparison, signal)
  vi.advanceTimersByTime(1999)
  await requestNexon({ ...comparison, dates: [...dates].reverse() }, signal)
  expect(fetch).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(1)
  await requestNexon(comparison, signal)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('유효한 캐시는 서버 대기 중에도 사용할 수 있고 503의 Retry-After 날짜를 따른다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  vi.setSystemTime(new Date('2026-01-10T10:00:00Z'))
  const retry = new Date(Date.now() + 30000).toUTCString()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': retry } }))
    .mockResolvedValueOnce(response())
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  await requestNexon(profileQuery(), signal)
  const equipment = { name: profile.name, dates: [] }
  await expect(requestNexon(equipment, signal)).rejects.toThrow('30초')
  await expect(requestNexon(profileQuery(), signal)).resolves.toEqual({ profile })
  vi.advanceTimersByTime(29999)
  await expect(requestNexon(equipment, signal)).rejects.toThrow('1초')
  expect(fetch).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(1)
  await requestNexon(equipment, signal)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('저장 한도를 넘기면 오래된 결과와 그 만료 타이머를 함께 제거한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8, 0]) {
    const name = '단풍' + index
    fetch.mockResolvedValueOnce(Response.json({ profile: { ...profile, name } }))
    await requestNexon({ ...profileQuery(), name }, signal)
  }
  expect(fetch).toHaveBeenCalledTimes(10)
  expect(vi.getTimerCount()).toBe(8)
  vi.advanceTimersByTime(300000)
  expect(vi.getTimerCount()).toBe(0)
})
