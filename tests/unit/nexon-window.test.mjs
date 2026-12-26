import { expect, it, vi } from 'vitest'
import { lookup } from '../../scripts/nexon.mjs'
import { resultSchema } from '../../src/providers/equipment'

const body = { name: '단풍', dates: [], equipmentWindow: true }
const icon = 'https://open.api.nexon.com/static/maplestory/item/icon/'
const image = 'https://open.api.nexon.com/static/maplestory/character/look/TEST'
const hat = {
  cash_item_equipment_slot: '모자',
  cash_item_equipment_part: '모자',
  cash_item_name: '단풍 모자',
  cash_item_icon: icon + 'TESTHAT',
}

function mockNexon(cash, android) {
  return vi.fn(async (url) => {
    if (url.pathname.endsWith('/id')) return Response.json({ ocid: 'abc' })
    expect(url.searchParams.get('ocid')).toBe('abc')
    if (url.pathname.endsWith('/basic'))
      return Response.json({
        character_name: '단풍',
        world_name: '루나',
        character_level: 275,
        character_class: '비숍',
        character_image: image,
      })
    if (url.pathname.endsWith('/item-equipment'))
      return Response.json({
        preset_no: 2,
        item_equipment: [
          {
            item_equipment_slot: '무기',
            item_name: '제네시스 스태프',
            item_icon: icon + 'KEMKJFJF',
            potential_option_grade: '레전드리',
          },
        ],
      })
    if (url.pathname.endsWith('/cashitem-equipment')) return cash
    if (url.pathname.endsWith('/android-equipment')) return android
    throw Error('예상하지 못한 요청')
  })
}

it('장비 창에 캐릭터 외형, 장비 등급, 착용 중인 캐시와 안드로이드만 전달한다', async () => {
  const request = mockNexon(
    Response.json({
      character_look_mode: '0',
      cash_item_equipment_base: [hat],
      cash_item_equipment_preset_1: [{ ...hat, cash_item_name: '미착용 모자' }],
    }),
    Response.json({ android_name: '단풍로이드', android_icon: icon + 'TESTANDROID' }),
  )
  const result = resultSchema.parse(await lookup(body, 'test-key', request))
  expect(request).toHaveBeenCalledTimes(5)
  expect(result.profile.image).toBe(image)
  expect(result.frames[0].items[0]).toMatchObject({
    slot: '무기',
    grade: '레전드리',
    icon: icon + 'KEMKJFJF',
  })
  expect(result.cash).toEqual([
    { slot: '모자', name: '단풍 모자', icon: hat.cash_item_icon, fields: { 부위: '모자' } },
  ])
  expect(result.android).toEqual({ name: '단풍로이드', icon: icon + 'TESTANDROID' })
})

it('외형 모드가 바뀌면 추가 캐시 장비를 표시하고 미착용 상태를 유지한다', async () => {
  const request = mockNexon(
    Response.json({
      character_look_mode: '1',
      cash_item_equipment_base: [hat],
      additional_cash_item_equipment_base: [],
    }),
    Response.json({ android_name: null, android_icon: null }),
  )
  const result = resultSchema.parse(await lookup(body, 'test-key', request))
  expect(result.cash).toEqual([])
  expect(result.android).toBeNull()
})

it('선택 조회 실패와 잘못된 응답은 미착용으로 표시하지 않고 기본 장비를 보존한다', async () => {
  const request = mockNexon(
    Response.json({}, { status: 429 }),
    Response.json({ android_name: '불완전한 응답' }),
  )
  const result = resultSchema.parse(await lookup(body, 'test-key', request))
  expect(result).not.toHaveProperty('cash')
  expect(result).not.toHaveProperty('android')
  expect(result.frames[0].items[0].name).toBe('제네시스 스태프')
})

it('선택 조회 하나가 실패해도 다른 결과를 유지하고 일반 조회는 추가 요청하지 않는다', async () => {
  const request = mockNexon(
    Response.json({ cash_item_equipment_base: [] }),
    Response.json({}, { status: 500 }),
  )
  const result = await lookup(body, 'test-key', request)
  expect(result.cash).toEqual([])
  expect(result).not.toHaveProperty('android')
  request.mockClear()
  const normal = await lookup({ name: body.name, dates: [] }, 'test-key', request)
  expect(request).toHaveBeenCalledTimes(3)
  expect(normal.profile).not.toHaveProperty('image')
  expect(normal.frames[0].items[0]).not.toHaveProperty('grade')
})

it('현재 장비 창과 비교 날짜 또는 기본 정보 전용 플래그의 조합은 조회 전에 거부한다', async () => {
  const request = vi.fn()
  await expect(lookup({ ...body, dates: ['2025-01-01'] }, 'key', request)).rejects.toThrow(/장비 창/)
  await expect(lookup({ ...body, profileOnly: true }, 'key', request)).rejects.toThrow(/장비 창/)
  expect(request).not.toHaveBeenCalled()
})
