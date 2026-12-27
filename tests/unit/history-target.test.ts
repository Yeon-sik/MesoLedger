import { afterEach, expect, it, vi } from 'vitest'
import { calculate } from '../../src/domain/ledger'
import { parseHistory, type EnhanceEvent } from '../../src/providers/enhanceHistory'
import { saveHistoryCosts } from '../../src/features/entries/historyCosts'
import { heldDuring, holdingPeriods, historyRange } from '../../src/features/entries/historyPeriod'
import {
  canSelectTogether,
  historyEntry,
  prepareHistory,
  priceRow,
} from '../../src/features/entries/historyReviewData'
import { portfolio } from '../../src/features/entries/portfolio'
import { day, fixture, item, record, register } from './ledger-fixtures'

afterEach(() => vi.useRealTimers())

function event(id: string, at: string, extra: Partial<EnhanceEvent> = {}): EnhanceEvent {
  return {
    fingerprint: id.repeat(64),
    name: '유월',
    world: '별빛',
    target: '가상장비',
    kind: 'starforce',
    pricing: { kind: 'starforce', stars: 17, safeguard: false, eventDiscount: 0 },
    category: '스타포스',
    description: '성공',
    occurredAt: at,
    ...extra,
  }
}
function purchase() {
  const data = fixture()
  const { itemId } = item(data)
  const owner = data.characters[0].id
  record(data, 'purchase', '150000000', { itemId, occurredAt: day(1) })
  function target() {
    const asset = portfolio(data).assets.find((a) => a.item.id === itemId)!
    return { asset, period: holdingPeriods(asset)[0] }
  }
  return { data, owner, itemId, target }
}

it('구매와 같은 날의 직전 기록, 다른 장비, 다른 캐릭터와 월드, 이미 반영된 강화 이력을 구분한다', () => {
  const { data, owner, itemId, target } = purchase()
  const old = event('a', day(2))
  const updated = saveHistoryCosts(data, owner, [{ event: old, itemId, amount: '10' }])
  const before = new Date(Date.parse(day(1)) - 1).toISOString()
  const bought = event('b', day(1))
  const events = [
    old,
    bought,
    event('c', before),
    event('d', day(1), { target: '가상 장비 II' }),
    event('e', day(3), { name: '다른 캐릭터' }),
    event('f', day(3), { world: '다른 월드' }),
  ]
  const { rows, counts } = prepareHistory(updated, owner, events, target())
  expect(counts).toEqual({ duplicates: 1, beforePurchase: 1, otherItem: 1, outsidePeriod: 0, unmatched: 2 })
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ event: bought, itemId, enabled: false, price: '' })
  expect(canSelectTogether(rows[0])).toBe(true)
})

it('이전 직전과 재취득 이후를 분리하고 클릭한 장비의 선택 기간 바깥에 쓰지 못한다', () => {
  const { data, owner, itemId, target } = purchase()
  const other = register(data, '이월')
  record(data, 'sale', '300000000', { itemId, occurredAt: day(6) })
  record(data, 'itemTransfer', '0', { itemId, occurredAt: day(2), toCharacterId: other.id })
  record(data, 'itemTransfer', '0', {
    itemId,
    occurredAt: day(4),
    characterId: other.id,
    accountId: other.accountId,
    toCharacterId: owner,
  })
  const focus = target()
  const periods = holdingPeriods(focus.asset)
  expect(periods.map((p) => [p.characterId, p.start, p.end, p.endedBy])).toEqual([
    [owner, day(4), day(6), 'sale'],
    [other.id, day(2), day(4), 'itemTransfer'],
    [owner, day(1), day(2), 'itemTransfer'],
  ])
  const events = [event('a', day(1)), event('b', day(2)), event('c', day(4)), event('d', day(6))]
  expect(prepareHistory(data, owner, events, focus).rows.map((r) => r.event)).toEqual([events[2]])
  expect(prepareHistory(data, owner, events, focus).counts.outsidePeriod).toBe(3)
  expect(heldDuring(periods[1], day(2))).toBe(true)
  expect(heldDuring(periods[1], day(4))).toBe(false)
  expect(() => saveHistoryCosts(data, owner, [{ event: events[0], itemId, amount: '100' }], focus)).toThrow(
    '보유 기간',
  )
  const applied = saveHistoryCosts(data, owner, [{ event: events[2], itemId, amount: '100' }], focus)
  expect(calculate(applied).items[0].realized).toBe(149999900n)
})

it('동명 장비가 겹치거나 같은 날 수기 비용을 쓴 경우 일괄 선택을 막고 다른 장비로 바꿔 저장하지 않는다', () => {
  const { data, owner, itemId, target } = purchase()
  const second = item(data)
  record(data, 'purchase', '520000000', { ...second, occurredAt: day(3) })
  record(data, 'enhance', '3000', { itemId, category: '기타', occurredAt: day(2) })
  const events = [event('a', day(1)), event('b', day(2)), event('c', day(3))]
  const { rows } = prepareHistory(data, owner, events, target())
  expect(rows.map(canSelectTogether)).toEqual([true, false, false])
  expect(rows[1].manual?.[0].amount).toBe('3000')
  expect(rows[2].choices[1].label).toContain('5억 2,000만')
  expect(rows[2].itemId).toBe(itemId)
  expect(prepareHistory(data, owner, events).rows[2].itemId).toBe('')
  const input = { event: events[2], amount: '500000' }
  expect(() => saveHistoryCosts(data, owner, [{ ...input, ...second }], target())).toThrow('선택한 장비')
  const saved = saveHistoryCosts(data, owner, [{ ...input, itemId }], target())
  expect(calculate(saved).items.find((i) => i.id === itemId)?.cost).toBe(150503000n)
  expect(calculate(saved).items.find((i) => i.id === second.itemId)?.cost).toBe(520000000n)
})

it('한국 시간의 자정 이전 처분과 2년 한도를 적용하고 종료한 구간은 API로 다시 요청하지 않는다', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-05-14T15:01:00Z'))
  const period = { characterId: '1', start: '2024-03-09T00:00:00.000Z', end: '2025-01-01T15:00:00.000Z' }
  expect(historyRange(period)).toEqual({ from: '2024-05-15', date: '2025-01-01', clipped: true })
  const expired = historyRange({ ...period, end: '2024-05-14T15:00:00.000Z' })
  expect(expired.date < expired.from).toBe(true)
  expect(historyRange({ characterId: '1', start: '2026-05-14T15:00:00.000Z' })).toEqual({
    from: '2026-05-15',
    date: '2026-05-15',
    clipped: false,
  })
})

it('넥슨 장비 분류를 비교에만 사용하고 실제 지출액이 없는 재화는 원가에 더하지 않는다', async () => {
  const { data, owner, itemId, target } = purchase()
  const parsed = await parseHistory(
    [
      {
        cube_history: [
          {
            id: 'private-id',
            character_name: '유월',
            target_item: '가상장비',
            item_equipment_part: '반지',
            cube_type: '블랙 큐브',
            date_create: day(2),
            amount: 777,
          },
        ],
      },
    ],
    data.characters[0],
  )
  const row = prepareHistory(data, owner, parsed.events, target()).rows[0]
  expect(row.event.equipmentPart).toBe('반지')
  expect(row.estimate?.amount).toBeUndefined()
  expect(row.price).toBe('')
  const applied = saveHistoryCosts(data, owner, [{ event: row.event, itemId, amount: '0' }], target())
  expect(calculate(applied).items[0].cost).toBe(150000000n)
  expect(applied.transactions.at(-1)).toMatchObject({ category: '블랙 큐브', amount: '0' })
  expect(JSON.stringify(applied)).not.toMatch(/private-id|equipmentPart|item_equipment_part/)
})

it('등록한 레벨, 보유 기간 안에서 유일한 이력 레벨, 같은 착용 장비 순서로 자동 계산한다', () => {
  const { data, owner, itemId, target } = purchase()
  const attempt = event('a', '2025-07-01T02:00:00.000Z')
  const potential = event('b', '2025-07-01T00:00:00.000Z', {
    kind: 'potential',
    itemLevel: 160,
    pricing: { kind: 'potential', grade: '에픽', zeroWeapon: false },
  })
  const earlier = {
    ...potential,
    fingerprint: 'c'.repeat(64),
    occurredAt: '2024-01-01T00:00:00.000Z',
    itemLevel: 120,
  }
  const lookup = (id: string) => (id === itemId ? 250 : undefined)
  const review = (events: EnhanceEvent[]) => prepareHistory(data, owner, events, target(), lookup)
  expect(review([attempt]).rows[0].price).toBe('255250300')
  const inferred = review([attempt, potential, earlier])
  expect(inferred.rows.map((row) => row.price)).toEqual(['66913100', '17000000'])
  expect(inferred.rows.every((row) => !row.enabled)).toBe(true)
  expect(inferred.settings.levels.get(itemId)?.source).toBe('강화 이력')
  const conflict = review([
    attempt,
    potential,
    { ...potential, fingerprint: 'd'.repeat(64), itemLevel: 150 },
  ])
  expect(conflict.rows[0].price).toBe('')
  data.items[0].equipmentLevel = 200
  expect(review([attempt, potential]).rows.map((row) => row.price)).toEqual(['130688600', '17000000'])
})

it('동명 장비를 직접 고르면 그 장비의 레벨로만 계산하고 수정한 금액과 빈칸은 유지한다', () => {
  const { data, owner, itemId } = purchase()
  const second = item(data)
  record(data, 'purchase', '110000000', { ...second, occurredAt: day(2) })
  data.items[0].equipmentLevel = 160
  data.items[1].equipmentLevel = 200
  const {
    rows: [row],
    settings,
  } = prepareHistory(data, owner, [event('b', '2025-07-01T00:00:00.000Z')])
  expect(row.estimate).toBeUndefined()
  expect(row.price).toBe('')
  expect(canSelectTogether(row)).toBe(false)
  const first = priceRow({ ...row, itemId }, settings)
  expect(first.price).toBe('66913100')
  const other = priceRow({ ...first, ...second }, settings)
  expect(other.price).toBe('130688600')
  expect(historyEntry(other).event.description).toContain('등록 시 예상 130,688,600 메소')
  for (const price of ['', '1억 500만']) {
    const edited = priceRow({ ...first, ...second, edited: true, price }, settings)
    expect(edited.price).toBe(price)
    expect(historyEntry(edited).amount).toBe(price || '0')
    expect(historyEntry(edited).event.description).not.toContain('등록 시 예상')
  }
})
