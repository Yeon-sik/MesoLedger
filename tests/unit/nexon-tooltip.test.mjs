import { expect, it, vi } from 'vitest'
import { lookup } from '../../scripts/nexon.mjs'
import { changes, resultSchema } from '../../src/providers/equipment'

const body = { name: '단풍', dates: [], equipmentWindow: true }
const weapon = {
  item_equipment_slot: '무기',
  item_equipment_part: '스태프',
  item_name: '아케인셰이드 스태프',
  cuttable_count: '7',
  item_base_option: { base_equipment_level: 200, int: '100', magic_power: 347 },
  equipment_level_increase: 0,
  item_add_option: { int: 50, all_stat: '5' },
  item_etc_option: { int: '36' },
  item_starforce_option: { int: 70 },
  item_exceptional_option: { exceptional_upgrade: 0 },
  item_total_option: { int: '256', all_stat: 5, magic_power: 347 },
  starforce: 17,
  starforce_scroll_flag: '0',
  scroll_upgrade: '9',
  scroll_upgradable_count: 0,
  scroll_resilience_count: '1',
  golden_hammer_flag: 1,
  potential_option_grade: '레전드리',
  potential_option_flag: 'false',
  potential_option_1: '마력 : +12%',
  potential_option_2: '마력 : +9%',
  potential_option_3: '마력 : +9%',
  additional_potential_option_grade: '유니크',
  additional_potential_option_flag: false,
  additional_potential_option_1: '마력 : +9%',
  additional_potential_option_2: null,
  additional_potential_option_3: 'INT : +6%',
  item_description: '전송할 필요 없는 설명',
}

function mockNexon(item) {
  return vi.fn(async (url) => {
    if (url.pathname.endsWith('/id')) return Response.json({ ocid: 'abc' })
    if (url.pathname.endsWith('/basic'))
      return Response.json({
        character_name: body.name,
        world_name: '루나',
        character_class: '비숍',
        character_level: 275,
      })
    if (url.pathname.endsWith('/item-equipment')) return Response.json({ item_equipment: [item] })
    if (url.pathname.endsWith('/cashitem-equipment'))
      return Response.json({
        cash_item_equipment_base: [{ cash_item_equipment_slot: '무기', cash_item_name: '캐시 무기' }],
      })
    if (url.pathname.endsWith('/android-equipment'))
      return Response.json({ android_name: null, android_icon: null })
    throw Error('예상하지 못한 요청')
  })
}

it('장비 창에 강화 방식별 수치와 두 잠재능력의 등급 및 순서를 유지한다', async () => {
  const request = mockNexon(weapon)
  const response = await lookup(body, 'mock', request)
  expect(request).toHaveBeenCalledTimes(5)
  expect(JSON.stringify(response)).not.toContain(weapon.item_description)
  const result = resultSchema.parse(response)
  const item = result.frames[0].items[0]
  expect(item.grade).toBe('레전드리')
  expect(item.detail).toEqual({
    part: '스태프',
    cuttableCount: '7',
    level: '200',
    levelIncrease: '0',
    base: { int: '100', magic_power: '347' },
    add: { int: '50', all_stat: '5' },
    etc: { int: '36' },
    starforceOption: { int: '70' },
    exceptional: { exceptional_upgrade: '0' },
    total: { int: '256', all_stat: '5', magic_power: '347' },
    starforce: '17',
    starforceScrollFlag: '0',
    scrollUpgrade: '9',
    scrollUpgradableCount: '0',
    scrollResilienceCount: '1',
    goldenHammerFlag: '1',
    potentialGrade: '레전드리',
    potentialFlag: 'false',
    potential: ['마력 : +12%', '마력 : +9%', '마력 : +9%'],
    additionalPotentialGrade: '유니크',
    additionalPotentialFlag: 'false',
    additionalPotential: ['마력 : +9%', 'INT : +6%'],
  })
  expect(result.cash[0]).not.toHaveProperty('detail')
})

it('수치 0을 누락과 구별하고 없는 강화 정보는 추정하지 않는다', async () => {
  const request = mockNexon({
    item_equipment_slot: '반지1',
    item_name: '반지',
    cuttable_count: '255',
    item_base_option: null,
    item_total_option: { max_hp: null, str: 0 },
    item_add_option: null,
    potential_option_1: null,
    starforce: 0,
    scroll_upgrade: null,
  })
  const result = resultSchema.parse(await lookup(body, 'mock', request))
  const item = result.frames[0].items[0]
  expect(item.detail).toMatchObject({
    level: '',
    starforce: '0',
    scrollUpgrade: '',
    potential: [],
    additionalPotential: [],
    potentialGrade: '',
  })
  expect(item.detail.total).toEqual({ str: '0' })
  expect(item.detail).not.toHaveProperty('cuttableCount')
  expect(item.detail.base).toEqual({})
  expect(item.detail.add).toEqual({})
  expect(item.fields['전체 옵션']).not.toContain('null')
})

it('과거 비교 응답에 상세 정보가 없어도 장비 창과 기존 비교 필드가 일치한다', async () => {
  const request = mockNexon(weapon)
  const window = resultSchema.parse(await lookup(body, 'mock', request))
  const comparison = await lookup({ name: body.name, dates: ['2025-01-01'] }, 'mock', request)
  for (const frame of comparison.frames) {
    expect(frame.items[0]).not.toHaveProperty('detail')
    expect(frame.items[0].fields).toMatchObject({
      스타포스: '17',
      '주문서 강화': '9',
      잠재능력: '레전드리 / 마력 : +12% / 마력 : +9% / 마력 : +9%',
      에디셔널: '유니크 / 마력 : +9% / INT : +6%',
    })
    expect(changes(frame.items, window.frames[0].items)).toEqual([])
  }
})
