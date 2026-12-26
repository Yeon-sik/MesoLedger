import { expect, it } from 'vitest'
import { itemIcon, iconBase, pickerSlots, equipmentSlots } from '../../src/providers/itemIcons'
import { changes, resultSchema } from '../../src/providers/equipment'

it('부위별 대표 아이콘과 명칭별 아이콘은 넥슨 이미지 경로만 사용한다', () => {
  expect(pickerSlots).toHaveLength(12)
  expect(new Set(equipmentSlots.map((slot) => itemIcon(slot)?.src)).size).toBe(equipmentSlots.length)
  for (const slot of equipmentSlots) {
    expect(itemIcon(slot)?.src).toMatch(
      /^https:\/\/open\.api\.nexon\.com\/static\/maplestory\/item\/icon\/[A-Z]{8}$/,
    )
  }
  expect(itemIcon('무기')?.src).toBe(iconBase + 'KELCJFIJ')
  expect(itemIcon('벨트')?.src).toBe(iconBase + 'KEOBJFJD')
  expect(itemIcon('벨트', '몽환의벨트')?.src).toBe(iconBase + 'KEOBJEOJ')
  expect(itemIcon('반지 2', '실버블라썸 링')?.src).toBe(iconBase + 'KEODIGKI')
  expect(itemIcon('귀걸이')).toEqual(itemIcon('귀고리'))
  expect(itemIcon('포켓아이템')).toEqual(itemIcon('포켓 아이템'))
  expect(itemIcon('기타')).toBeUndefined()
})

it('API가 반환한 넥슨 아이콘만 우선하고 아이콘 URL 변경은 장비 변동으로 세지 않는다', () => {
  const icon = iconBase + 'KELFJFJE'
  const gear = { name: '테스트', slot: '무기', fields: {}, icon }
  const data = resultSchema.parse({
    profile: { name: '테스트', world: '루나', job: '나이트로드', level: 270 },
    frames: [{ day: '', items: [gear] }],
  })
  expect(data.frames[0].items?.[0].icon).toBe(icon)
  expect(itemIcon('무기', gear.name, icon)?.src).toBe(icon)
  expect(changes([gear], [{ ...gear, icon: null }])).toEqual([])
  for (const invalid of [
    'https://example.org/icon',
    icon + '?name=abc',
    icon + '#other',
    icon + '/file',
    iconBase + '../file',
    'data:image/png;base64,abc',
  ]) {
    expect(itemIcon('무기', '', invalid)).toEqual(itemIcon('무기'))
  }
})
