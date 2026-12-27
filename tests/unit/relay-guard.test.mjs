import { afterEach, expect, it, vi } from 'vitest'
import { lookup } from '../../scripts/nexon-lookup.mjs'
import { LookupCache, RateError, Visitors, verifyToken } from '../../worker/guard.mjs'

afterEach(() => vi.useRealTimers())

function mockRelay(overrides = {}) {
  const cache = new LookupCache()
  const calls = []
  const request = async (url) => {
    const path = url.pathname.split('/').at(-1)
    const key = url.searchParams.get('date') ?? path
    calls.push(key)
    if (overrides[key]) return overrides[key]()
    if (path === 'id') return Response.json({ ocid: '1' })
    if (path === 'basic')
      return Response.json({
        character_name: '단풍',
        world_name: '루나',
        character_class: '비숍',
        character_level: 260,
      })
    if (path === 'cashitem-equipment') return Response.json({ cash_item_equipment_base: [] })
    return Response.json({ item_equipment: [] })
  }
  const compare = (dates) => lookup({ name: '단풍', dates }, 'mock', request, undefined, cache)
  const equipmentWindow = () =>
    lookup({ name: '단풍', dates: [], equipmentWindow: true }, 'mock', request, undefined, cache)
  return { calls, compare, equipmentWindow }
}

it('프로필, 현재 장비, 과거 장비는 각각의 만료 시점까지 재사용한다', async () => {
  vi.useFakeTimers()
  const start = Date.parse('2026-02-01T00:00:00Z')
  vi.setSystemTime(start)
  const { calls, compare } = mockRelay()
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

it('안드로이드 미착용도 현재 장비와 같이 180초 동안 재사용한 뒤 다시 확인한다', async () => {
  vi.useFakeTimers()
  const start = Date.now()
  const android = vi
    .fn()
    .mockReturnValueOnce(Response.json({ android_name: null, android_icon: null }))
    .mockReturnValueOnce(Response.json({ android_name: '단풍로이드', android_icon: 'icon' }))
  const { calls, equipmentWindow } = mockRelay({ 'android-equipment': android })
  expect((await equipmentWindow()).android).toBeNull()
  expect(calls.splice(0)).toHaveLength(5)
  vi.setSystemTime(start + 179999)
  expect((await equipmentWindow()).android).toBeNull()
  expect(calls).toEqual([])
  vi.setSystemTime(start + 180000)
  expect((await equipmentWindow()).android).toEqual({ name: '단풍로이드', icon: 'icon' })
  expect(calls).toEqual(['item-equipment', 'cashitem-equipment', 'android-equipment'])
})

it('안드로이드 조회 오류와 잘못된 응답은 미착용으로 저장하지 않고 즉시 재시도한다', async () => {
  const android = vi
    .fn()
    .mockReturnValueOnce(Response.json({}, { status: 500 }))
    .mockReturnValueOnce(Response.json({ android_name: null }))
    .mockReturnValueOnce(Response.json({ android_name: null, android_icon: null }))
  const { equipmentWindow } = mockRelay({ 'android-equipment': android })
  expect(await equipmentWindow()).not.toHaveProperty('android')
  expect(await equipmentWindow()).not.toHaveProperty('android')
  expect((await equipmentWindow()).android).toBeNull()
  expect(android).toHaveBeenCalledTimes(3)
})

it('집계되지 않은 과거 날짜는 캐시하지 않고 응답이 준비되면 재사용한다', async () => {
  const prior = '2025-01-15'
  const history = vi
    .fn()
    .mockReturnValueOnce(Response.json({ error: { name: 'OPENAPI00004' } }, { status: 400 }))
    .mockReturnValueOnce(Response.json({ error: { name: 'OPENAPI00009' } }, { status: 400 }))
    .mockReturnValueOnce(Response.json({ item_equipment: [] }))
  const { compare } = mockRelay({ [prior]: history })
  expect((await compare([prior])).frames[1].items).toBeNull()
  expect((await compare([prior])).frames[1].items).toBeNull()
  expect((await compare([prior])).frames[1].items).toEqual([])
  expect((await compare([prior])).frames[1].items).toEqual([])
  expect(history).toHaveBeenCalledTimes(3)
})

it('각 조회의 남은 시간은 가장 먼저 만료되는 구성 요소를 따르고 다른 조회와 독립적이다', async () => {
  vi.useFakeTimers()
  const cache = new LookupCache()
  await cache.get('slot', 180, async () => null, { cacheNull: true })
  vi.advanceTimersByTime(178000)
  const gear = cache.forRequest()
  const profile = cache.forRequest()
  await gear.get('slot', 180, async () => 'unused')
  await gear.get('id', 600, async () => 'ocid')
  await profile.get('id', 600, async () => 'unused')
  expect(gear.secondsLeft()).toBe(2)
  expect(profile.secondsLeft()).toBe(600)
  vi.advanceTimersByTime(2100)
  expect(gear.secondsLeft()).toBe(0)
  await profile.get('unavailable', 86400, async () => null)
  expect(profile.secondsLeft()).toBe(0)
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
