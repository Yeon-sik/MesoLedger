import { describe, expect, it } from 'vitest'
import { parseISO } from 'date-fns'
import { bossWeek, comparisonWeeks, weeklyIncome } from '../../src/features/insights/weeks'

describe('주보 달력과 비교', () => {
  it('목요일부터 수요일까지 연말·연초 경계를 넘나든다', () => {
    const yearEnd = { from: '2025-12-25', to: '2025-12-31' }
    const newYear = { from: '2026-01-01', to: '2026-01-07' }
    expect(bossWeek('2025-12-31')).toEqual(yearEnd)
    expect(bossWeek('2025-12-31', 1)).toEqual(newYear)
    expect(bossWeek('2026-01-01')).toEqual(newYear)
    expect(bossWeek('2026-01-01', -1)).toEqual(yearEnd)
  })

  it('진행 중인 주와 직전주의 같은 요일까지 비교한다', () => {
    expect(comparisonWeeks('2026-01-07', '2026-01-03')).toEqual({
      current: { from: '2026-01-01', to: '2026-01-03' },
      previous: { from: '2025-12-25', to: '2025-12-27' },
    })
    expect(comparisonWeeks('2025-12-25', '2026-01-03')).toEqual({
      current: { from: '2025-12-25', to: '2025-12-25' },
      previous: { from: '2025-12-18', to: '2025-12-18' },
    })
    expect(comparisonWeeks('2026-01-14', '2026-01-03')).toBeNull()
  })

  it('지원 범위를 벗어나는 주차로 이동하지 않는다', () => {
    expect(bossWeek('0001-01-01', -1)).toBeNull()
    expect(bossWeek('9999-12-31', 1)).toBeNull()
  })

  it('메소 수익만 현지 자정 경계와 정수 정밀도를 지켜 합산한다', () => {
    const occurredAt = parseISO('2026-01-01T00:00').toISOString()
    const last = parseISO('2026-01-07T23:59:59.999').toISOString()
    const next = parseISO('2026-01-08T00:00').toISOString()
    const income = 12345678901234567890123456n
    expect(
      weeklyIncome(
        [
          { type: 'boss', currency: 'MESO', income, occurredAt },
          { type: 'hunt', currency: 'MESO', income: 50n, occurredAt: last },
          { type: 'other', currency: 'MESO', income: 7n, occurredAt },
          { type: 'hunt', currency: 'MESO', income: 900n, occurredAt: next },
          { type: 'other', currency: 'MP', income: 800n, occurredAt },
        ],
        bossWeek('2026-01-01')!,
      ),
    ).toEqual({ boss: income, hunt: 50n, other: 7n, all: income + 57n })
  })
})
