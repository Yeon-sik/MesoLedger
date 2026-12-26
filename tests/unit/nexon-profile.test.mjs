import { expect, it, vi } from 'vitest'
import { lookup } from '../../scripts/nexon.mjs'

const body = { name: ' 단풍 ', dates: [], profileOnly: true }

it('캐릭터 등록용 조회는 식별자와 기본 정보만 요청하고 장부 입력값만 돌려준다', async () => {
  const request = vi.fn(async (url, options) => {
    expect(options.headers['x-nxopen-api-key']).toBe('test-key')
    if (url.pathname === '/maplestory/v1/id') {
      expect(url.searchParams.get('character_name')).toBe('단풍')
      return Response.json({ ocid: 'test-ocid' })
    }
    expect(url.pathname).toBe('/maplestory/v1/character/basic')
    expect(url.searchParams.get('ocid')).toBe('test-ocid')
    return Response.json({
      character_name: '단풍',
      world_name: '루나',
      character_class: '비숍',
      character_level: 275,
      character_guild_name: '비공개',
    })
  })
  await expect(lookup(body, 'test-key', request)).resolves.toEqual({
    profile: { name: '단풍', world: '루나', job: '비숍', level: 275 },
  })
  expect(request).toHaveBeenCalledTimes(2)
})

it('기본 정보 요청에 비교 날짜나 잘못된 옵션이 있거나 키가 없으면 호출하지 않는다', async () => {
  const request = vi.fn()
  await expect(lookup({ ...body, dates: ['2025-01-01'] }, 'key', request)).rejects.toThrow(/날짜/)
  await expect(lookup({ ...body, profileOnly: 'true' }, 'key', request)).rejects.toThrow()
  await expect(lookup(body, '', request)).rejects.toThrow(/KEY/)
  expect(request).not.toHaveBeenCalled()
})

it('profileOnly가 false이면 현재 장비 조회를 유지한다', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ocid: 'test-ocid' }))
    .mockResolvedValueOnce(
      Response.json({
        character_name: '단풍',
        world_name: '루나',
        character_class: '비숍',
        character_level: 275,
      }),
    )
    .mockResolvedValueOnce(Response.json({ item_equipment: [] }))
  const result = await lookup({ ...body, profileOnly: false }, 'test-key', request)
  expect(result.frames).toEqual([{ day: '', preset: null, items: [] }])
  expect(request.mock.calls[2][0].pathname).toBe('/maplestory/v1/character/item-equipment')
})
