import { afterEach, expect, it, vi } from 'vitest'
import { lookup } from '../../scripts/nexon-lookup.mjs'
import { LookupCache, RateError, Visitors, verifyToken } from '../../worker/guard.mjs'

afterEach(() => vi.useRealTimers())

it('프로필, 현재 장비, 과거 장비는 각각의 만료 시점까지 재사용한다', async () => {
  vi.useFakeTimers()
  const start = Date.parse('2026-02-01T00:00:00Z')
  vi.setSystemTime(start)
  const cache = new LookupCache()
  const calls = []
  const request = async (url) => {
    const path = url.pathname.split('/').at(-1)
    calls.push(url.searchParams.get('date') ?? path)
    if (path === 'id') return Response.json({ ocid: '1' })
    if (path === 'basic')
      return Response.json({
        character_name: '단풍',
        world_name: '루나',
        character_class: '비숍',
        character_level: 260,
      })
    return Response.json({ item_equipment: [] })
  }
  const compare = (dates) => lookup({ name: '단풍', dates }, 'mock', request, undefined, cache)
  const prior = '2026-01-15'
  await compare([prior])
  await compare([prior, '2026-01-14'])
  expect(calls.splice(0)).toEqual(['id', 'basic', 'item-equipment', prior, '2026-01-14'])
  vi.setSystemTime(start + 180000)
  await compare([prior])
  expect(calls.splice(0)).toEqual(['item-equipment'])
  vi.setSystemTime(start + 600000)
  await compare([prior])
  expect(calls.splice(0)).toEqual(['id', 'basic', 'item-equipment'])
  vi.setSystemTime(start + 86400000)
  await compare([prior])
  expect(calls).toEqual(['id', 'basic', 'item-equipment', prior])
})

it('실패한 요청, 빈 결과, 다른 닉네임은 캐시를 공유하지 않는다', async () => {
  const cache = new LookupCache()
  const load = vi
    .fn()
    .mockRejectedValueOnce(Error('timeout'))
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('A')
    .mockResolvedValueOnce('B')
  await expect(cache.get('a', 60, load)).rejects.toThrow('timeout')
  expect(await cache.get('a', 60, load)).toBeNull()
  expect(await cache.get('a', 60, load)).toBe('A')
  expect(await cache.get('b', 60, load)).toBe('B')
})

it('잦은 요청과 여러 IP에 걸친 급증에는 보안 확인이 필요하며 시간당 한도를 넘으면 차단한다', () => {
  const visitors = new Visitors()
  for (let i = 0; i < 99; i++) expect(visitors.challengeRequired(String(i), 0)).toBe(false)
  expect(visitors.challengeRequired('new', 0)).toBe(true)
  for (let i = 0; i < 120; i++) {
    expect(visitors.challengeRequired('repeat', 60000 + i * 12000)).toBe(i >= 30)
  }
  expect(() => visitors.challengeRequired('repeat', 1800000)).toThrow(RateError)
  expect(visitors.challengeRequired('repeat', 5000000)).toBe(false)
})

it('Turnstile 토큰은 공개 사이트와 조회 작업에 맞아야 한다', async () => {
  const hostname = 'yeon-sik.github.io'
  const send = vi.fn(async () => Response.json({ success: true, hostname, action: 'other' }))
  expect(await verifyToken('secret', '', hostname, send)).toBe(false)
  expect(await verifyToken('secret', 'x'.repeat(2049), hostname, send)).toBe(false)
  expect(send).not.toHaveBeenCalled()
  expect(await verifyToken('secret', 'token', hostname, send)).toBe(false)
})
