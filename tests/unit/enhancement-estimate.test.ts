import { expect, it } from 'vitest'
import { estimateEnhancement } from '../../src/domain/enhancementEstimate'
import { parseHistory } from '../../src/providers/enhanceHistory'

const character = { name: '유월', world: '별빛' }
const base = {
  character_name: character.name,
  target_item: '가상 장비',
  date_create: '2026-05-31T23:00:00+09:00',
  id: '원본 식별자',
}
async function star(stars: number, options: Record<string, unknown> = {}) {
  const { events } = await parseHistory(
    [
      {
        starforce_history: [
          {
            ...base,
            before_starforce_count: stars,
            item_upgrade_result: '실패(유지)',
            upgrade_item: '',
            superior_item_flag: '슈페리얼 장비 미해당',
            destroy_defence: '파괴 방지 미적용',
            ...options,
          },
        ],
      },
    ],
    character,
  )
  return events[0]
}

// KMS single-attempt costs (200-level column, not cumulative expected costs).
// Cross-checked against https://www.mesusi.com/game-info and the March 2025 price changes.
it.each([
  [0, '223200'],
  [9, '2223200'],
  [10, '9083700'],
  [11, '20891500'],
  [12, '38048200'],
  [13, '63349500'],
  [14, '111984100'],
  [15, '71316500'],
  [16, '83999600'],
  [17, '130688600'],
  [18, '324061900'],
  [19, '578974200'],
  [20, '148612400'],
  [21, '269601800'],
  [22, '189988600'],
  [29, '389303700'],
] as const)('200제 %i성에서 실패해도 강화 직전 별로 1회 비용을 계산한다', async (stars, amount) => {
  const attempt = await star(stars, { after_starforce_count: stars })
  expect(estimateEnhancement(attempt, 200).amount).toBe(amount)
})

it('메소 할인만 한 번 적용하고 파괴 방지 추가분은 할인 전 기본가로 계산한다', async () => {
  const attempt = await star(17, {
    destroy_defence: '파괴 방지 적용',
    after_starforce_count: 18,
    item_upgrade_result: '성공',
    starforce_event_list: [
      { success_rate: '100', starforce_event_range: '5,10,15', extra: '비공개 정보' },
      {
        cost_discount_rate: null,
        destroy_decrease_rate: '30',
        starforce_event_range: '15,16,17,18,19,20,21',
      },
      { cost_discount_rate: '30', starforce_event_range: '0~29' },
      { cost_discount_rate: '30%', starforce_event_range: '15,16,17' },
      { recovery_cost_discount_rate: '20', starforce_event_range: '0~29' },
    ],
    amount: 1,
    suggestedMeso: '2',
  })
  const estimate = estimateEnhancement(attempt, 200, { mvp: 10, pcRoom: true })
  expect(estimate.amount).toBe('352859220')
  expect(estimate.basis).toMatch(/17성 기본 130,688,600.*이벤트 30% 할인.*파괴 방지 \+200%/)
  expect(estimate.basis).not.toMatch(/MVP|PC방/)
  expect(JSON.stringify(attempt)).not.toMatch(/원본 식별자|비공개 정보|starforce_event_list|suggestedMeso/)
})

it('강화 전 16성까지 MVP와 PC방 할인율을 합친 뒤 이벤트를 곱한다', async () => {
  const attempt = await star(16, {
    destroy_defence: '사용',
    starforce_event_list: [{ cost_discount_rate: '30%', starforce_event_range: '0성 ~ 16성' }],
  })
  const estimate = estimateEnhancement(attempt, 200, { mvp: 10, pcRoom: true })
  expect(estimate.amount).toBe('217978962')
  expect(estimate.basis).toMatch(/MVP 10%.*PC방 5%.*이벤트 30%/)
  const destroyed = await star(18, {
    after_starforce_count: 0,
    item_upgrade_result: '파괴',
    starforce_event_list: [
      { cost_discount_rate: '30', starforce_event_range: '15,16,17' },
      { cost_discount_rate: '50', starforce_event_range: '0~17' },
      { recovery_cost_discount_rate: '20' },
    ],
  })
  expect(estimateEnhancement(destroyed, 200).amount).toBe('324061900')
})

it('한국 시간 개편 경계와 파괴 방지 요율을 보존한다', async () => {
  const old = { date_create: '2025-03-20T02:59:59+09:00' }
  expect(estimateEnhancement(await star(17, old), 200).amount).toBe('98016700')
  expect(estimateEnhancement(await star(17, { date_create: '2025-03-20T01:00:00Z' }), 200).amount).toBe(
    '130688600',
  )
  expect(estimateEnhancement(await star(16, { ...old, destroy_defence: '사용' }), 200).amount).toBe(
    '167999200',
  )
  expect(
    estimateEnhancement(await star(17, { ...old, destroy_defence: '사용' }), 200).amount,
  ).toBeUndefined()
  expect(estimateEnhancement(await star(25, old), 200).amount).toBeUndefined()
  expect(
    estimateEnhancement(await star(1, { date_create: '2024-01-25T05:00:00+09:00' }), 200).amount,
  ).toBeUndefined()
})

it.each([
  { before_starforce_count: null },
  { before_starforce_count: 30 },
  { upgrade_item: '스타포스 18성 강화권' },
  { upgrade_item: '펄스 인핸서' },
  { protect_shield: '프로텍트 실드 사용' },
  { superior_item_flag: '슈페리얼 장비 해당' },
  { destroy_defence: '미상' },
  { destroy_defence: '사용', event_field_flag: '파괴 방지 필드 이벤트 적용' },
  { starforce_event_list: [{ cost_discount_rate: '30', starforce_event_range: '알 수 없음' }] },
  { starforce_event_list: [{ cost_discount_rate: '30' }, { cost_discount_rate: '10' }] },
  { starforce_event_list: [{ cost_discount_rate: '130%' }] },
  { starforce_event_list: '미상' },
])('불명확하거나 특수한 시도는 수기로 남긴다 (%j)', async (options) => {
  const estimate = estimateEnhancement(await star(17, options), 200)
  expect(estimate.amount).toBeUndefined()
  expect(estimate.basis).toBeTruthy()
})

it('잠재는 해당 시도의 레벨과 이전 등급을 우선하며 미라클 타임을 비용 할인으로 간주하지 않는다', async () => {
  const { events } = await parseHistory(
    [
      {
        potential_history: [
          {
            ...base,
            item_level: 160,
            potential_type: '에디셔널 잠재능력',
            additional_potential_option_grade: '레전드리',
            upgrade_guarantee: true,
            miracle_time_flag: '적용',
            before_potential_option: [{ grade: '레어' }],
            before_additional_potential_option: [{ grade: '유니크' }],
            after_additional_potential_option: [{ grade: '레전드리' }],
          },
        ],
      },
    ],
    character,
  )
  const estimate = estimateEnhancement(events[0], 250, { mvp: 10, pcRoom: true })
  expect(estimate.amount).toBe('70550000')
  expect(estimate.basis).toMatch(/Lv. 160.*유니크/)
})

it('제로의 200 미만 무기에는 변경 이후에만 200제 재설정 단가를 쓴다', async () => {
  const { events } = await parseHistory(
    [
      {
        potential_history: [
          {
            ...base,
            item_level: 170,
            item_equipment_part: '태도',
            potential_type: '잠재능력',
            potential_option_grade: '에픽',
            date_create: '2026-12-17T09:00:00+09:00',
          },
        ],
      },
    ],
    character,
  )
  expect(estimateEnhancement(events[0]).amount).toBe('18000000')
  expect(estimateEnhancement({ ...events[0], occurredAt: '2026-12-16T17:59:00Z' }).amount).toBeUndefined()
})

it('레벨별 최대 별 수를 초과하는 강화는 자동 계산하지 않는다', async () => {
  for (const [level, limit] of [
    [94, 5],
    [107, 8],
    [117, 10],
    [127, 15],
    [137, 20],
    [138, 30],
  ]) {
    expect(estimateEnhancement(await star(limit - 1), level).amount).toBeDefined()
    expect(estimateEnhancement(await star(limit), level).amount).toBeUndefined()
  }
})
