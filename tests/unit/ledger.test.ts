import { describe, expect, it } from 'vitest'
import { calculate } from '../../src/domain/ledger'
import { uid } from '../../src/domain/model'
import { validate } from '../../src/domain/validation'
import { day, eok, fixture, item, record, register, session } from './ledger-fixtures'

const E = 100_000_000n

describe('원장 재생', () => {
  it('캐릭터별 원가와 통화 잔액의 합은 여러 번 이전한 뒤에도 전체 장부와 같다', () => {
    const d = fixture()
    const a = d.characters[0]
    const b = register(d, '둘째', a.accountId)
    const c = register(d, '셋째')
    const gear = item(d)
    record(d, 'opening', '600')
    record(d, 'charge', '9000', { currency: 'KRW', toAmount: '8000', toCurrency: 'MP' })
    record(d, 'accountTransfer', '5000', { currency: 'MP', toCharacterId: b.id })
    record(d, 'exchange', '1000', {
      characterId: b.id,
      currency: 'MP',
      toCurrency: 'MESO',
      toAmount: '350',
    })
    record(d, 'transfer', '150', { characterId: b.id, toCharacterId: c.id })
    record(d, 'purchase', '500', gear)
    record(d, 'itemTransfer', '0', { ...gear, toCharacterId: b.id })
    record(d, 'enhance', '100', { ...gear, characterId: b.id })
    record(d, 'itemTransfer', '0', { ...gear, characterId: b.id, toCharacterId: c.id })
    const values = d.characters.map((player) => calculate(d, { characterId: player.id }))
    const total = calculate(validate(d))
    expect(total).toMatchObject({ balance: 350n, heldCost: 600n, mp: 7000n, income: 0n, cash: 9000n })
    for (const key of ['balance', 'heldCost', 'mp', 'income', 'cash', 'realized', 'investment'] as const) {
      expect(values.reduce((sum, player) => sum + player[key], 0n)).toBe(total[key])
    }
    expect(values[2].heldCost).toBe(600n)
    expect(values[2].investment).toBe(0n)
    expect(calculate(d, { accountId: a.accountId }).outflow).toBe(750n)
    expect(total.outflow).toBe(600n)
  })

  it('발생 일시가 같을 때 생성 순서로 원가를 복원하고 원본 배열은 유지한다', () => {
    const d = fixture()
    const fields = { ...item(d), occurredAt: day(1) }
    record(d, 'purchase', '50', fields)
    record(d, 'enhance', '30', fields)
    const sale = record(d, 'sale', '100', { ...fields, fee: '1' })
    d.transactions.reverse()
    expect(calculate(validate(d)).realized).toBe(19n)
    expect(d.transactions[0].id).toBe(sale.id)
  })

  it('100억 유입 → 40억 취득 → 10억 강화 → 수정 및 삭제를 재계산한다', () => {
    const d = fixture()
    record(d, 'boss', eok(100))
    expect(calculate(validate(d))).toMatchObject({ balance: 100n * E, income: 100n * E })
    const gear = item(d)
    const purchase = record(d, 'purchase', eok(40), gear)
    expect(calculate(validate(d))).toMatchObject({ balance: 60n * E, heldCost: 40n * E, expenses: 0n })
    record(d, 'enhance', eok(10), gear)
    expect(calculate(validate(d))).toMatchObject({
      balance: 50n * E,
      heldCost: 50n * E,
      investment: 50n * E,
    })
    purchase.amount = eok(20)
    expect(calculate(validate(d))).toMatchObject({ balance: 70n * E, heldCost: 30n * E })
    d.transactions.pop()
    expect(calculate(validate(d))).toMatchObject({ balance: 80n * E, heldCost: 20n * E })
    d.transactions.shift()
    expect(calculate(validate(d))).toMatchObject({ balance: -20n * E, income: 0n })
  })

  it('순매각대금 85억, 실현손익 -35억을 활동 수익과 중복 집계하지 않는다', () => {
    const d = fixture()
    const gear = item(d)
    record(d, 'purchase', eok(100), gear)
    record(d, 'enhance', eok(20), gear)
    record(d, 'sale', eok(90), { ...gear, fee: eok(5) })
    const result = calculate(validate(d))
    expect(result).toMatchObject({
      balance: -35n * E,
      inflow: 85n * E,
      outflow: 120n * E,
      investment: 120n * E,
      realized: -35n * E,
      heldCost: 0n,
      income: 0n,
      expenses: 0n,
    })
    expect(result.items[0]).toMatchObject({
      status: 'sold',
      cost: 120n * E,
      realized: -35n * E,
      unrealized: null,
    })
    // A sale-only report must retain the earlier purchase and enhancements as its cost basis.
    expect(calculate(d, { type: 'sale', from: '2025-03-03' })).toMatchObject({
      realized: -35n * E,
      inflow: 85n * E,
      outflow: 0n,
      investment: 0n,
      balance: -35n * E,
    })
  })

  it('미평가, 명시적 0원, 일부 평가 및 날짜별 최근 평가를 구분한다', () => {
    const d = fixture()
    const gear = item(d)
    record(d, 'purchase', eok(120), gear)
    record(d, 'purchase', eok(20), item(d))
    expect(calculate(validate(d))).toMatchObject({ valuation: null, unrealized: null, unvalued: 2 })
    d.valuations.push(
      { id: uid(), ...gear, amount: '0', valuedAt: day(4) },
      { id: uid(), ...gear, amount: eok(140), valuedAt: day(3) },
    )
    expect(calculate(validate(d), { to: '2025-03-03' })).toMatchObject({
      valuation: 140n * E,
      unrealized: 20n * E,
      unvalued: 1,
      heldCost: 140n * E,
    })
    expect(calculate(d)).toMatchObject({ valuation: 0n, unrealized: -120n * E, unvalued: 1 })
  })

  it('이전 후 원가를 승계하고 폐기 시 보유 원가 전액을 손실로 인식한다', () => {
    const d = fixture()
    const gear = item(d)
    const c = register(d, '달빛')
    const owner = { characterId: c.id, accountId: c.accountId }
    record(d, 'purchase', eok(100), gear)
    record(d, 'itemTransfer', '0', { ...gear, toCharacterId: c.id })
    record(d, 'enhance', eok(20), { ...gear, ...owner })
    expect(calculate(validate(d), owner)).toMatchObject({
      heldCost: 120n * E,
      investment: 20n * E,
      balance: -20n * E,
    })
    expect(calculate(d, { accountId: d.accounts[0].id }).items).toHaveLength(0)
    const total = calculate(d)
    expect(total.entries.reduce((n, e) => n + e.costDelta, 0n)).toBe(120n * E)
    expect(total).toMatchObject({ income: 0n, realized: 0n, heldCost: 120n * E })
    record(d, 'discard', '0', { ...gear, ...owner })
    expect(calculate(validate(d))).toMatchObject({
      realized: -120n * E,
      heldCost: 0n,
      income: 0n,
      balance: -120n * E,
    })
  })

  it('시작 잔액, 조정, 계정 간 이전은 수익이 아니며 내부 이전은 합계에 영향이 없다', () => {
    const d = fixture()
    const c = register(d, '달빛')
    record(d, 'opening', eok(330))
    record(d, 'adjustment', eok(1), { decrease: true })
    record(d, 'transfer', eok(30), { toCharacterId: c.id })
    expect(calculate(validate(d))).toMatchObject({
      balance: 329n * E,
      income: 0n,
      expenses: 0n,
      inflow: 330n * E,
      outflow: E,
    })
    expect(calculate(d, { accountId: c.accountId })).toMatchObject({
      balance: 30n * E,
      income: 0n,
      inflow: 30n * E,
    })
    expect(calculate(d, { characterId: d.characters[0].id })).toMatchObject({
      balance: 299n * E,
      outflow: 31n * E,
    })
  })

  it('현금 지출은 한 번만, 통화 교환은 원장 두 개에 기록한다', () => {
    const d = fixture()
    record(d, 'charge', '10000', { currency: 'KRW', toCurrency: 'MP', toAmount: '10000' })
    record(d, 'exchange', '8000', { currency: 'MP', toCurrency: 'MESO', toAmount: eok(1) })
    expect(calculate(validate(d))).toMatchObject({
      cash: 10000n,
      balance: E,
      income: 0n,
      mp: 2000n,
      expenses: 0n,
    })
    record(d, 'exchange', eok(1), { toCurrency: 'MP', toAmount: '7000' })
    record(d, 'expense', '300', { currency: 'MP' })
    record(d, 'pcbang', '4000', { currency: 'KRW' })
    record(d, 'cash', '900', { currency: 'KRW' })
    expect(calculate(validate(d))).toMatchObject({
      cash: 14900n,
      pcbang: 4000n,
      mp: 8700n,
      balance: 0n,
      expenses: 0n,
    })
  })

  it('금액과 합계가 안전한 Number 범위를 넘어도 1메소 단위가 유지된다', () => {
    const d = fixture()
    record(d, 'hunt', '999999999999999999999999999999')
    record(d, 'other', '2')
    record(d, 'expense', '1')
    expect(calculate(validate(d))).toMatchObject({
      balance: 10n ** 30n,
      income: 10n ** 30n + 1n,
      expenses: 1n,
    })
  })

  it('기간 시작과 종료를 로컬 달력 기준으로 포함하며 이전 장비와 잔액을 이어받는다', () => {
    const d = fixture()
    record(d, 'other', '40', { occurredAt: new Date(2025, 2, 1, 23, 59, 59, 999).toISOString() })
    record(d, 'boss', '10', { occurredAt: new Date(2025, 2, 2, 0).toISOString() })
    record(d, 'expense', '2', { occurredAt: new Date(2025, 2, 2, 23, 59, 59, 999).toISOString() })
    record(d, 'boss', '4', { occurredAt: new Date(2025, 2, 3, 0).toISOString() })
    const dayTwo = calculate(validate(d), { from: '2025-03-02', to: '2025-03-02' })
    expect(dayTwo).toMatchObject({ balance: 48n, income: 10n, expenses: 2n })
    expect(dayTwo.entries).toHaveLength(2)
  })
})

describe('참조 무결성 및 중복', () => {
  it('다른 소유자의 강화, 취득 전 판매, 중복 매각과 매각 후 평가를 거부한다', () => {
    const d = fixture()
    const c = register(d, '달빛')
    const gear = item(d)
    record(d, 'purchase', '0', gear)
    const tx = record(d, 'enhance', '10', { ...gear, characterId: c.id, accountId: c.accountId })
    expect(() => validate(d)).toThrow(/보유한 캐릭터/)
    d.transactions.pop()
    const sale = record(d, 'sale', '50', { ...gear, occurredAt: day(0) })
    expect(() => validate(d)).toThrow(/취득/)
    sale.occurredAt = day(2)
    record(d, 'sale', '20', gear)
    expect(() => validate(d)).toThrow(/이미/)
    d.transactions.pop()
    d.valuations.push({ id: uid(), ...gear, amount: tx.amount, valuedAt: day(3) })
    expect(() => validate(d)).toThrow(/보유 기간/)
  })

  it('유형별 통화·금액·수수료 조건 위반을 거부한다', () => {
    const d = fixture()
    record(d, 'cash', '5000')
    expect(() => validate(d)).toThrow(/통화/)
    d.transactions = []
    record(d, 'exchange', '20', { toAmount: '10', toCurrency: 'MESO' })
    expect(() => validate(d)).toThrow(/교환/)
    d.transactions = []
    const gear = item(d)
    record(d, 'purchase', '0', gear)
    const sale = record(d, 'sale', '1', { ...gear, fee: '2' })
    expect(() => validate(d)).toThrow(/수수료/)
    sale.fee = '0'
    sale.amount = '0'
    expect(() => validate(d)).toThrow(/0보다/)
    for (const value of ['-1', '01', '1.0', 'NaN', '1e2', 'Infinity', '2'.repeat(31)]) {
      sale.amount = value
      expect(() => validate(d)).toThrow(/amount/)
    }
  })

  it('UUID가 달라도 완전히 같은 거래와 두 번째 시작 잔액은 거부한다', () => {
    const d = fixture()
    const tx = record(d, 'boss', '500')
    d.transactions.push({ ...tx, id: uid() })
    expect(() => validate(d)).toThrow(/동일한 거래/)
    d.transactions.pop()
    record(d, 'opening', '0')
    record(d, 'opening', '10')
    expect(() => validate(d)).toThrow(/시작 잔액/)
  })

  it('지갑, 계정, 받는 캐릭터, 관련 거래 참조를 검사한다', () => {
    const d = fixture()
    const x = register(d, '달빛')
    const tx = record(d, 'accountTransfer', '1', { toCharacterId: x.id })
    expect(() => validate(d)).toThrow(/계정 내/)
    tx.type = 'transfer'
    tx.toCharacterId = tx.characterId
    expect(() => validate(d)).toThrow(/다른 캐릭터/)
    tx.toCharacterId = x.id
    tx.relatedId = uid()
    expect(() => validate(d)).toThrow(/관련 거래/)
    delete tx.relatedId
    tx.accountId = x.accountId
    expect(() => validate(d)).toThrow(/계정과 캐릭터/)
    d.wallets.pop()
    expect(() => validate(d)).toThrow(/지갑/)
  })

  it('모든 캐릭터의 열린 타이머 중복과 경계가 겹치는 수동 기록을 거부한다', () => {
    const d = fixture()
    const x = register(d, '달빛')
    const a = session(d, day(1))
    const b = session(d, day(2), undefined, { characterId: x.id })
    expect(() => validate(d)).toThrow(/겹칩니다/)
    a.end = day(3)
    b.end = day(4)
    expect(() => validate(d)).toThrow(/겹칩니다/)
    a.end = day(2)
    expect(validate(d).sessions).toHaveLength(2)
    b.end = day(2)
    expect(() => validate(d)).toThrow(/종료 시각/)
  })

  it('PC방 결제 한 건은 같은 캐릭터의 한 세션에만 연결한다', () => {
    const d = fixture()
    const payment = record(d, 'pcbang', '1500', { currency: 'KRW' })
    const fields = { pcbang: true, transactionId: payment.id }
    session(d, day(1), day(2), fields)
    expect(calculate(validate(d)).cash).toBe(1500n)
    session(d, day(2), day(3), fields)
    expect(() => validate(d)).toThrow(/여러 기록/)
    d.transactions.pop()
    expect(() => validate(d)).toThrow(/PC방/)
  })
})
