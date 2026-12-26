import { it, expect } from 'vitest'
import { lookup } from '../../scripts/nexon.mjs'
import { changes } from '../../src/providers/equipment'
it('한 번 확인한 OCID로 날짜별 장비를 비교하고 비밀키를 제외한다', async () => {
  const calls = []
  const result = await lookup(
    { name: '단풍', dates: ['2024-05-02', '2024-05-01'] },
    'mock-key',
    async (url, opts) => {
      calls.push(url.pathname)
      expect(opts.headers['x-nxopen-api-key']).toBe('mock-key')
      if (url.pathname.endsWith('/id')) {
        expect(url.searchParams.get('character_name')).toBe('단풍')
        return Response.json({ ocid: 'abc' })
      }
      expect(url.searchParams.get('ocid')).toBe('abc')
      if (url.pathname.endsWith('/basic'))
        return Response.json({
          character_name: '단풍',
          character_class: '비숍',
          character_level: 250,
          world_name: '루나',
        })
      if (url.searchParams.get('date') === '2024-05-01')
        return Response.json({ error: { name: 'OPENAPI00004' } }, { status: 400 })
      return Response.json({
        item_equipment: [
          {
            item_equipment_slot: '무기',
            item_name: '지팡이',
            item_icon: 'https://open.api.nexon.com/static/maplestory/item/icon/KEMKJFJF',
            starforce: url.searchParams.has('date') ? '17' : '22',
          },
        ],
      })
    },
  )
  expect(calls).toHaveLength(5)
  expect(JSON.stringify(result)).not.toContain('mock-key')
  const [now, old, missing] = result.frames
  expect(now.items[0].icon).toBe('https://open.api.nexon.com/static/maplestory/item/icon/KEMKJFJF')
  expect(missing.items).toBeNull()
  expect(changes(old.items, now.items)[0]).toMatchObject({ kind: '옵션 변경', fields: ['스타포스'] })
  expect(changes([], now.items)[0].kind).toBe('장착')
  expect(changes(now.items, [])[0].kind).toBe('해제')
  expect(changes(old.items, [{ ...now.items[0], name: '다른 장비' }])[0].kind).toBe('교체')
})
it('키 없음, 호출 제한, 미래 비교일을 구분한다', async () => {
  const data = { name: '단풍', dates: [] }
  await expect(lookup(data, '')).rejects.toThrow(/KEY/)
  await expect(lookup(data, 'mock', async () => Response.json({}, { status: 429 }))).rejects.toThrow(/한도/)
  await expect(lookup({ ...data, dates: ['2099-01-01'] }, 'mock')).rejects.toThrow(/날짜/)
})
