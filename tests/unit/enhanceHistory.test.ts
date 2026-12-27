import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { parseHistory } from '../../src/providers/enhanceHistory'
import { estimateEnhancement } from '../../src/domain/enhancementEstimate'

const character = { name: '단풍A', world: '루나' }
const row = {
  id: '원본 비공개 식별자',
  character_name: '단풍a',
  target_item: '제네시스 스태프',
  date_create: '2026-02-01T01:00:00+09:00',
  item_upgrade_result: '유지',
}
const hash = (kind: string) =>
  createHash('sha256')
    .update(JSON.stringify([kind, row.id]))
    .digest('hex')

it('파일 여러 개와 API 응답을 합쳐 같은 종류의 같은 이력만 한 번 반영한다', async () => {
  const star = {
    ...row,
    world_name: character.world,
    before_starforce_count: 0,
    after_starforce_count: 1,
    item_upgrade_result: '성공',
    upgrade_item: '스타포스 강화권',
    destroy_defence: '사용',
    meso: 42,
    api_key: '비공개 키',
    suggestedMeso: '999',
  }
  const { events, excluded, duplicates, partial } = await parseHistory(
    [
      {
        next_cursor: '비공개 커서',
        starforce_history: [
          star,
          { ...star, world_name: '스카니아' },
          { ...star, character_name: '단풍aa' },
        ],
        cube_history: [{ ...row, date_create: '2026-02-02T10:00:00Z', cube_type: '프라임 큐브' }],
      },
      {
        next_cursor: null,
        starforce_history: [star, star],
      },
    ],
    character,
  )
  expect({ excluded, duplicates, partial }).toEqual({ excluded: 2, duplicates: 2, partial: true })
  expect(events).toHaveLength(2)
  expect(events[0]).toMatchObject({ kind: 'cube', category: '프라임 큐브', fingerprint: hash('cube') })
  expect(events[1]).toMatchObject({
    kind: 'starforce',
    fingerprint: hash('starforce'),
    world: character.world,
    occurredAt: '2026-01-31T16:00:00.000Z',
    target: star.target_item,
    category: star.upgrade_item,
  })
  expect(events[1].description).toMatch(/넥슨.*스타포스.*0성 → 1성.*파괴 방지.*성공/)
  expect(JSON.stringify(events)).not.toMatch(/비공개|api_key|meso|suggestedMeso|event_hash/)
})

it('기록이 없으면 정상적으로 빈 목록을 반환한다', async () => {
  expect(await parseHistory([{ potential_history: [], next_cursor: '' }], character)).toEqual({
    events: [],
    duplicates: 0,
    excluded: 0,
    partial: false,
  })
})

it.each([
  [159, '레어', '4000000', '9750000'],
  [160, '에픽', '17000000', '29050000'],
  [199, '유니크', '36125000', '70550000'],
  [200, '레전드리', '45000000', '88000000'],
  [249, '유니크', '38250000', '74800000'],
  [250, '레어', '5000000', '12250000'],
  [300, '에픽', '20000000', '34300000'],
] as const)(
  'Lv.%i %s 장비의 잠재와 에디셔널에 각각 해당 등급의 1회 단가만 제안한다',
  async (level, grade, normal, additional) => {
    const base = { ...row, item_level: level, target_item: '모자', item_equipment_part: '모자' }
    const page = {
      potential_history: [
        { ...base, potential_type: '잠재능력', potential_option_grade: grade },
        {
          ...base,
          id: '에디',
          potential_type: '에디셔널 잠재능력',
          potential_option_grade: '미상',
          additional_potential_option_grade: grade,
        },
      ],
    }
    const { events } = await parseHistory([page], character)
    expect(events.map((e) => estimateEnhancement(e).amount)).toEqual([normal, additional])
    expect(events[1].category).toMatch(/에디셔널/)
  },
)

it('소울 잠재능력 단가는 증폭 단계와 무관하다', async () => {
  const rows = ['레어', '에픽', '유니크', '레전드리'].map((grade, i) => ({
    ...row,
    id: grade,
    soul_potential_grade: grade,
    soul_potential_amplified_grade: i + 1,
  }))
  const { events } = await parseHistory([{ soul_potential_history: rows }], character)
  expect(events.map((e) => estimateEnhancement(e).amount)).toEqual([
    '20000000',
    '40000000',
    '65000000',
    '88000000',
  ])
  expect(events[1].description).toMatch(/소울.*에픽.*증폭 2단계/)
})

it('등급 상승, 예외 무기, 불명확한 종류·등급·레벨이나 큐브에는 단가를 추측하지 않는다', async () => {
  const base = { ...row, item_level: 190, potential_type: '잠재능력', potential_option_grade: '유니크' }
  const potential_history = [
    { item_level: 301 },
    { item_level: undefined },
    { potential_type: '기타' },
    { potential_option_grade: '기타' },
    { item_equipment_part: '태도' },
    { target_item: '라피스 7형' },
    { upgrade_guarantee: true },
    { item_upgrade_result: '등급 상승 성공' },
  ].map((item, i) => ({ ...base, ...item, id: String(i) }))
  const { events } = await parseHistory(
    [
      {
        potential_history,
        cube_history: [{ ...base, cube_type: '펄스 인핸서' }],
        soul_potential_history: [{ ...row, soul_potential_grade: '에픽', item_upgrade_result: '등급업' }],
      },
    ],
    character,
  )
  expect(events).toHaveLength(potential_history.length + 2)
  expect(events.every((e) => estimateEnhancement(e).amount === undefined)).toBe(true)
})

it('일반과 에디셔널은 첫 옵션의 재설정 전 등급을 쓰고 소울의 등급 변경은 직접 확인한다', async () => {
  const before = [{ grade: '에픽', value: '원본 옵션' }]
  const after = [{ grade: '유니크', value: '새 옵션' }]
  const base = { ...row, item_level: 200, potential_type: '잠재능력', potential_option_grade: '유니크' }
  const { events } = await parseHistory(
    [
      {
        potential_history: [
          { ...base, before_potential_option: before, after_potential_option: after },
          {
            ...base,
            id: '다른 기록',
            potential_type: '에디셔널 잠재능력',
            additional_potential_option_grade: '유니크',
            before_additional_potential_option: before,
            after_additional_potential_option: after,
          },
        ],
        soul_potential_history: [
          {
            ...row,
            soul_potential_grade: '유니크',
            before_soul_potential_option: before,
            after_soul_potential_option: after,
          },
        ],
      },
    ],
    character,
  )
  expect(events).toHaveLength(3)
  expect(events.map((e) => estimateEnhancement(e).amount)).toEqual(['18000000', '30800000', undefined])
  expect(JSON.stringify(events)).not.toContain('옵션')
})

it('잘못된 파일·식별자·시각·수치에는 부분 결과나 입력값을 돌려주지 않는다', async () => {
  for (const input of [
    null,
    {},
    { invalid_history: [] },
    { cube_history: {} },
    ...[
      { id: ' ' },
      { id: undefined, event_hash: '비공개' },
      { date_create: '2026-02-30T00:00:00+09:00' },
      { date_create: '2026-02-01T00:00:00' },
      { character_name: null },
      { target_item: '비공개\n항목' },
      { item_level: -1 },
      { item_level: '160' },
    ].map((bad) => ({ cube_history: [row, { ...row, ...bad }] })),
  ]) {
    await expect(parseHistory([input], character)).rejects.toThrow(/^넥슨 강화 내역의 JSON/)
  }
  await expect(parseHistory([{ cube_history: Array(10_001).fill(row) }], character)).rejects.toThrow(
    '10,000',
  )
})
