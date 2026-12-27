import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Budget } from '../../worker/budget.mjs'

// Execute the actual Durable Object SQL with the same synchronous cursor API.
let db: DatabaseSync
const storage = {
  sql: {
    exec(query: string, ...params: SQLInputValue[]) {
      const rows = db.prepare(query).all(...params)
      return { toArray: () => rows }
    },
  },
}
beforeEach(() => {
  db = new DatabaseSync(':memory:')
})
afterEach(() => db.close())

function budget(perSecond = 20, perDay = 50_000) {
  return new Budget(storage, { perSecond, perDay })
}

it('한 초에 호출 100건을 시도해도 20건만 허용하고 거절된 요청은 행을 쓰지 않는다', () => {
  const limiter = budget()
  const burst = Array.from({ length: 100 }, () => limiter.reserve(1, 1_999))
  expect(burst.filter(({ allowed }) => allowed)).toHaveLength(20)
  expect(budget().reserve(1, 2_000)).toEqual({ allowed: false, retryAfter: 1 })
  expect(budget().reserve(1, 2_998).allowed).toBe(false)
  expect(db.prepare('SELECT total_changes() AS writes').get()?.writes).toBe(20)
  expect(budget().reserve(1, 2_999)).toEqual({ allowed: true, retryAfter: 0 })
  expect(db.prepare('SELECT COUNT(*) AS n FROM nexon_budget').get()?.n).toBe(1)
})

it('예약 전체가 허용될 때만 차감하고 정확히 1초가 지난 호출부터 복구한다', () => {
  const limiter = budget(5, 10)
  expect(limiter.reserve(2, 0).allowed).toBe(true)
  expect(limiter.reserve(2, 500).allowed).toBe(true)
  expect(limiter.reserve(2, 600).allowed).toBe(false)
  expect(limiter.reserve(1, 700).allowed).toBe(true)
  expect(limiter.reserve(3, 1_000).allowed).toBe(false)
  expect(limiter.reserve(2, 1_000).allowed).toBe(true)
  expect(limiter.reserve(4, 2_000).allowed).toBe(false)
  expect(limiter.reserve(3, 2_000).allowed).toBe(true)
})

it.each([
  ['2026-01-01T14:59:59Z', '2026-01-02T00:00:00Z', 9 * 3_600 + 1],
  ['2026-01-01T23:59:59Z', '2026-01-02T15:00:00Z', 15 * 3_600 + 1],
] as const)('UTC와 한국 날짜가 둘 다 바뀌어야 일일 한도가 복구된다 (%s)', (start, reset, wait) => {
  const now = Date.parse(start)
  expect(budget(5, 2).reserve(2, now).allowed).toBe(true)
  expect(budget(5, 2).reserve(1, now)).toEqual({ allowed: false, retryAfter: wait })
  expect(budget(5, 2).reserve(1, Date.parse(reset) - 1)).toEqual({ allowed: false, retryAfter: 1 })
  expect(budget(5, 2).reserve(1, Date.parse(reset)).allowed).toBe(true)
})

it('시계가 뒤로 이동하거나 한도를 잘못 설정해도 허용량이 늘지 않는다', () => {
  expect(() => budget(21)).toThrow(RangeError)
  expect(() => budget(20, 50_001)).toThrow(RangeError)
  expect(() => budget(NaN)).toThrow(RangeError)
  const limiter = budget()
  expect(() => limiter.reserve(0, 0)).toThrow(RangeError)
  expect(() => limiter.reserve(1, NaN)).toThrow(RangeError)
  expect(limiter.reserve(1, 86_400_000).allowed).toBe(true)
  expect(limiter.reserve(1, 0).allowed).toBe(false)
})
