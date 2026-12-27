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

it('조회별로 1분 동안 성공 결과만 재사용하고 장부 데이터는 요청에서 제외한다', async () => {
  const { requestNexon } = await import('../../src/providers/nexon')
  const fetch = vi.fn(() => Promise.resolve(response()))
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  const body = { ...profileQuery(), alias: '내 계정', memo: '개인 메모' }
  await requestNexon(body, signal)
  expect(fetch).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({ body: JSON.stringify(query), credentials: 'omit', redirect: 'error' }),
  )
  vi.advanceTimersByTime(59999)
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

it('429 대기 시간을 표시하고 이상 응답과 오류는 캐시하지 않는다', async () => {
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
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('형식')
  await expect(requestNexon(profileQuery(), signal)).rejects.toThrow('직접 입력')
  await expect(requestNexon(profileQuery(), signal)).resolves.toEqual({ profile })
  expect(fetch).toHaveBeenCalledTimes(4)
})
