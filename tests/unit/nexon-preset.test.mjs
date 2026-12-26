import { expect, it } from 'vitest'
import { lookup } from '../../scripts/nexon.mjs'
import { resultSchema } from '../../src/providers/equipment'

it('조회 시점마다 적용된 프리셋만 전달하고 이전 연결 프로그램 응답도 허용한다', async () => {
  const result = await lookup({ name: '단풍', dates: ['2025-11-01'] }, 'test-key', async (url) => {
    if (url.pathname.endsWith('/id')) return Response.json({ ocid: 'abc' })
    if (url.pathname.endsWith('/basic'))
      return Response.json({
        character_name: '단풍',
        character_class: '비숍',
        character_level: 275,
        world_name: '루나',
      })
    return Response.json({
      preset_no: url.searchParams.has('date') ? 2 : 1,
      item_equipment: [],
      item_equipment_preset_1: [{ item_name: '비활성 프리셋' }],
    })
  })
  expect(resultSchema.parse(result).frames.map((frame) => frame.preset)).toEqual([1, 2])
  expect(result.frames[1]).toEqual({ day: '2025-11-01', preset: 2, items: [] })
  expect(
    resultSchema.parse({ ...result, frames: [{ day: '', items: [] }] }).frames[0].preset,
  ).toBeUndefined()
})
