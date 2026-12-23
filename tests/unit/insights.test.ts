import { describe, expect, it } from 'vitest'
import { parseISO } from 'date-fns'
import {
  emptyData,
  makeWallets,
  uid,
  type Transaction,
  type PlaySession,
  type Data,
} from '../../src/domain/model'
import { validateReferences } from '../../src/domain/validation'
import {
  bounds,
  byHour,
  clock,
  duration,
  hourly,
  overlap,
  payback,
  simulate,
  weeksText,
} from '../../src/features/insights/math'
import { dashboardCharts, profitability, report, timeCharts } from '../../src/features/insights/reports'
import { sessionData, sessionTime } from '../../src/features/insights/sessions'

const iso = (input: string) => parseISO(input).toISOString()
function fixture() {
  const data = emptyData()
  data.accounts = ['A', 'B'].map((name) => ({ name, id: uid() }))
  data.characters = data.accounts.map(({ id, name }) => ({
    id: uid(),
    accountId: id,
    name: '모험가' + name,
    role: '본캐',
    memo: '',
    createdAt: iso('2024-01-01'),
    world: name,
    job: '전사',
    archived: false,
  }))
  data.wallets = data.characters.flatMap((c) => makeWallets(c.id))
  function tx(type: Transaction['type'], amount: string, date: string, extra: Partial<Transaction> = {}) {
    const occurredAt = iso(date)
    data.transactions.push({
      id: uid(),
      accountId: data.accounts[0].id,
      characterId: data.characters[0].id,
      currency: 'MESO',
      type,
      amount,
      occurredAt,
      createdAt: occurredAt,
      updatedAt: occurredAt,
      category: '주간 보스',
      description: '',
      ...extra,
    })
  }
  const play: PlaySession = {
    id: uid(),
    characterId: data.characters[0].id,
    activity: '보스',
    category: '주간 보스',
    pcbang: true,
    start: iso('2024-01-01T23:30:00'),
    end: iso('2024-01-02T01:30:00'),
  }
  return { data, tx, play }
}
describe('시나리오와 단순 회수기간', () => {
  const plan = {
    cost: 1000n,
    balance: 1200n,
    additional: 110n,
    maintenance: 30n,
    disposal: 320n,
    weeks: 10,
  }
  it('유지비를 주마다 한 번만 빼고 처분 포함·미포함을 나눈다', () => {
    expect(simulate(plan)).toEqual({
      liquid: 200n,
      weekly: 80n,
      earnings: 800n,
      payback: 13n,
      withoutSale: -200n,
      withSale: 120n,
    })
  })
  it('주간 증가분이 0 또는 음수이면 회수 불가', () => {
    expect(weeksText(payback(100n, 0n))).toBe('회수 불가')
    expect(simulate({ ...plan, maintenance: 111n }).payback).toBeNull()
    expect(payback(0n, 0n)).toBe(0n)
  })
  it('자금 부족과 손실에도 부호를 보존한다', () => {
    expect(simulate({ ...plan, balance: 100n, maintenance: 121n })).toMatchObject({
      liquid: -900n,
      earnings: -110n,
    })
  })
  it('기간 및 금액의 잘못된 값은 거부한다', () => {
    expect(() => simulate({ ...plan, weeks: 0 })).toThrow()
    expect(() => simulate({ ...plan, weeks: 1.5 })).toThrow()
    expect(() => simulate({ ...plan, disposal: -1n })).toThrow()
  })
  it('큰 정수의 주수와 누적 결과도 정확하다', () => {
    const big = 10n ** 29n
    expect(payback(big + 1n, 10n)).toBe(big / 10n + 1n)
    expect(simulate({ ...plan, additional: big, weeks: 5200 }).earnings).toBe(
      (big - plan.maintenance) * 5200n,
    )
  })
})

describe('플레이 시간과 PC방 지출', () => {
  it('자정 경계에 걸친 세션을 활동한 현지 날짜와 시간대로 나눈다', () => {
    const { data, play } = fixture()
    data.sessions = [play]
    const summary = report(data, {})
    const series = timeCharts(data, summary)
    expect(series.daily).toEqual([
      { name: '2024-01-01', values: [1800000n, 1800000n] },
      { name: '2024-01-02', values: [5400000n, 5400000n] },
    ])
    expect(series.hours.map((p) => p.values[0])).toEqual([3600000n, 1800000n, 1800000n])
    expect(summary.timeMs).toEqual(7200000)
    expect(report(data, { from: '2024-01-02' }).timeMs).toEqual(5400000)
    expect(report(data, { to: '2024-01-01' }).timeMs).toEqual(1800000)
  })
  it('진행 중인 기록은 통계에서 제외하고 중복 타이머는 차단한다', () => {
    const { data, play } = fixture()
    data.sessions = [{ ...play, end: undefined }]
    expect(report(data, {}).timeMs).toBe(0)
    data.sessions.push({ ...play, id: uid(), start: iso('2024-01-04'), end: undefined })
    expect(() => validateReferences(data)).toThrow(/겹칩니다/)
  })
  it('시작 또는 종료를 다시 편집해도 결제와 시간을 중복 집계하지 않는다', () => {
    const { data, play } = fixture()
    const first = validateReferences(sessionData(data, play, '4,000'))
    const changed = validateReferences(
      sessionData(first, { ...play, end: iso('2024-01-02T00:30:00') }, '5000', first.sessions[0]),
    )
    expect(changed.transactions).toHaveLength(1)
    expect(changed.sessions).toHaveLength(1)
    expect(changed.sessions[0].transactionId).toBe(first.sessions[0].transactionId)
    expect(report(changed, {})).toMatchObject({ hourlyPc: 5000n, ledger: { cash: 5000n, pcbang: 5000n } })
    const cleared = validateReferences(
      sessionData(changed, { ...play, pcbang: false }, '', changed.sessions[0]),
    )
    expect(cleared.transactions).toHaveLength(0)
    expect(cleared.sessions[0].transactionId).toBeUndefined()
  })
  it('결제는 결제일에만, 기회비용은 실제 시간으로 따로 집계한다', () => {
    const { data, play } = fixture()
    const d = sessionData(data, play, '6000')
    d.settings.hourlyValue = '10000'
    expect(report(d, {})).toMatchObject({ opportunity: 20000n, hourlyPc: 3000n, ledger: { cash: 6000n } })
    expect(report(d, { from: '2024-01-02' })).toMatchObject({ opportunity: 15000n, ledger: { cash: 0n } })
  })
  it('금액과 분모 0을 구분한다', () => {
    expect(hourly(0n, 1)).toBe(0n)
    expect(hourly(18n, 0)).toBeNull()
    expect(hourly(-81n, 7200000)).toBe(-40n)
    expect(duration(6180000)).toBe('1시간 43분')
    expect(clock(3601000)).toBe('01:00:01')
  })
  it('초 단위의 날짜 경계와 인접한 시간을 이중 집계하지 않는다', () => {
    const start = +parseISO('2024-02-29T23:59:59')
    const parts: number[] = []
    byHour(start, start + 2000, (_day, _hour, ms) => parts.push(ms))
    expect(parts).toEqual([1000, 1000])
    expect(overlap(start, start + 1000, bounds({ from: '2024-03-01', to: '2024-03-01' }))).toBe(0)
  })
  it('존재하지 않는 시각과 미래 입력을 거부한다', () => {
    expect(() => sessionTime('2024-02-30T13:00')).toThrow()
    expect(() => sessionTime('2999-12-31T13:00')).toThrow()
    expect(sessionTime('2024-03-03T22:00')).toBe(iso('2024-03-03T22:00:00'))
  })
  it('초가 0으로 생략된 입력도 타이머의 밀리초를 보존한다', () => {
    const original = iso('2024-03-03T22:00:00.512')
    expect(sessionTime('2024-03-03T22:00', original)).toBe(original)
  })
  it('장부에서 별도로 고친 결제 시각은 시간 편집으로 덮어쓰지 않는다', () => {
    const { data, play } = fixture()
    const saved = sessionData(data, play, '1000')
    const separate = iso('2024-01-02T00:00:00')
    saved.transactions[0].occurredAt = separate
    const edited = sessionData(saved, { ...play, category: '새 카테고리' }, '1000', saved.sessions[0])
    expect(edited.transactions[0].occurredAt).toBe(separate)
  })
})

describe('대시보드와 수익성 분석', () => {
  function equip(data: Data) {
    const item = { id: uid(), name: '반지', slot: '손', memo: '' }
    data.items.push(item)
    return { itemId: item.id }
  }
  it('시작 잔액과 포인트 소비는 메소 순수익에서 제외한다', () => {
    const { data, tx, play } = fixture()
    data.sessions = [play]
    tx('opening', '400', '2024-01-01')
    tx('boss', '100', '2024-01-02')
    tx('expense', '40', '2024-01-03')
    tx('expense', '700', '2024-01-04', { currency: 'MP' })
    tx('hunt', '60', '2024-01-10')
    const scope = { to: '2024-01-10' }
    const r = report(data, scope)
    expect(r).toMatchObject({ activity7: 60n, activity30: 120n, netIncome: 120n, hourlyIncome: 60n })
    const detail = profitability(data, scope, r)
    expect(detail.chars[0]).toMatchObject({ income: 160n, expenses: 40n })
    expect(detail.accounts[0]).toMatchObject({ income: 160n, expenses: 40n })
    expect(detail.boss[0]).toMatchObject({ income: 100n, perHour: 50n })
    expect(detail.weekly[0]).toEqual({ name: '2024-01-01', values: [100n] })
    expect(dashboardCharts(data, scope, r).monthly[0].values).toEqual([160n, 40n])
  })
  it('장비 이전과 판매 시 원가가 사라지거나 판매금이 두 번 더해지지 않는다', () => {
    const { data, tx } = fixture()
    const item = equip(data)
    const receiver = { accountId: data.accounts[1].id, characterId: data.characters[1].id }
    tx('opening', '1000', '2024-01-01')
    tx('purchase', '400', '2024-01-02', item)
    tx('enhance', '100', '2024-01-03', item)
    tx('itemTransfer', '0', '2024-01-04', { ...item, toCharacterId: receiver.characterId })
    tx('sale', '600', '2024-01-05', { ...item, ...receiver, fee: '20' })
    validateReferences(data)
    const all = report(data, {})
    expect(all.netIncome).toBe(0n)
    expect(dashboardCharts(data, {}, all).changes.map((p) => p.values[0])).toEqual([
      1000n,
      1000n,
      1000n,
      1000n,
      1080n,
    ])
    const scope = { accountId: receiver.accountId, from: '2024-01-04', type: 'sale' as const }
    const filtered = report(data, scope)
    expect(filtered.ledger.realized).toBe(80n)
    expect(dashboardCharts(data, scope, filtered).changes.map((p) => p.values[0])).toEqual([500n, 580n])
  })
  it('원가, 평가액 미입력과 필터 종료일 이전의 자산 이력을 구분한다', () => {
    const { data, tx } = fixture()
    const item = equip(data)
    tx('opening', '100', '2024-01-01')
    tx('purchase', '90', '2024-01-02', item)
    data.valuations.push({ id: uid(), ...item, amount: '120', valuedAt: iso('2024-01-10') })
    expect(report(data, { to: '2024-01-05' }).assetEstimate).toBeNull()
    expect(report(data, { to: '2024-01-10' }).assetEstimate).toBe(130n)
    expect(report(data, { world: 'B' }).assetEstimate).toBe(0n)
  })
  it('단일 유형 필터를 걸어도 전체 회수기간에는 수입과 투자 원가가 함께 반영된다', () => {
    const { data, tx } = fixture()
    tx('purchase', '100', '2024-01-01', equip(data))
    tx('boss', '10', '2024-01-02')
    for (const type of ['boss', 'purchase'] as const) {
      const scope = { from: '2024-01-01', to: '2024-01-07', type }
      expect(profitability(data, scope, report(data, scope))).toMatchObject({
        recovery: 10n,
        recoveryInvestment: 100n,
        rate: 10n,
      })
    }
  })
  it('주간 순수익이 1메소 미만이어도 회수주수를 정확히 올린다', () => {
    const { data, tx } = fixture()
    tx('purchase', '10', '2024-01-01', equip(data))
    tx('boss', '1', '2024-01-02')
    const scope = { from: '2024-01-01', to: '2024-01-10' }
    expect(profitability(data, scope, report(data, scope)).recovery).toBe(15n)
  })
})
