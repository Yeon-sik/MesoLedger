import { expect, it } from 'vitest'
import { avatarSource, boardSlots, groupEquipment } from '../../src/providers/equipmentWindow'
import { liveIcon } from '../../src/providers/itemIcons'
import { optionText } from '../../src/providers/equipment'

it('25칸은 중복 없이 캐릭터 중앙 영역을 비우고 중복 계열은 번호를 유지한다', () => {
  const taken = new Set<string>()
  for (const [, , col, row] of boardSlots) {
    expect(row <= 4 && col >= 3 && col <= 5).toBe(false)
    taken.add([col, row].join('-'))
  }
  expect(taken.size).toBe(25)
  const { board, extra } = groupEquipment(
    ['반지4', '펜던트1', '펜던트2', '한벌옷', '기계심장', '신규 부위'].map((slot) => ({
      slot,
      name: slot,
      fields: {},
    })),
  )
  expect([...board.keys()]).toEqual(['반지4', '펜던트', '펜던트2', '상의', '기계 심장'])
  expect(extra.map((x) => x.slot)).toEqual(['신규 부위'])
})
it('캐릭터와 아이템은 넥슨 원본 경로만 허용한다', () => {
  const path = 'https://open.api.nexon.com/static/maplestory/character/look/'
  const avatar = path + 'ABC?wmotion=W00'
  expect(avatarSource(avatar)).toBe(avatar)
  for (const url of [
    path + '../item',
    path + 'TEST?url=https://test.com',
    path + '%2fpath',
    'https://example.org/TEST',
  ]) {
    expect(avatarSource(url)).toBeUndefined()
  }
  expect(liveIcon(avatar)).toBeUndefined()
  expect(liveIcon(null)).toBeUndefined()
  expect(liveIcon('https://open.api.nexon.com/static/maplestory/item/icon/KEMKJFJF?x=123')).toBeUndefined()
})
it('장비 옵션의 0과 퍼센트 표시를 다듬고 원래 잠재능력 문구를 보존한다', () => {
  expect(optionText('전체 옵션', 'equipment_level_decrease 0 · all_stat 6 · attack_power 20')).toBe(
    '올스탯 6% · 공격력 20',
  )
  expect(optionText('잠재능력', '데미지 +12%')).toBe('데미지 +12%')
})
