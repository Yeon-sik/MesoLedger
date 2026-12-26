import { expect, it } from 'vitest'
import { exportBackup, parseBackup } from '../../src/database/backup'
import { exportCsv } from '../../src/database/csv'
import { calculate } from '../../src/domain/ledger'
import { validate } from '../../src/domain/validation'
import {
  lineAmount,
  saveEquipmentCosts,
  updateCostLine,
  type CostLine,
} from '../../src/features/entries/equipmentCosts'
import { day, eok, fixture, record, register } from './ledger-fixtures'

const purchase = { name: '제네시스 스태프', slot: '무기', memo: '본캐', amount: '30억' }
const trace: CostLine = {
  category: '주문의 흔적',
  unitPrice: '2,500',
  quantity: '1만',
  currency: 'MESO',
  description: '일요일',
}
const potential = { ...trace, category: '잠재능력', unitPrice: '4억', quantity: '1' }
function create(lines: CostLine[]) {
  const data = fixture()
  return saveEquipmentCosts(data, {
    characterId: data.characters[0].id,
    occurredAt: day(1),
    purchase,
    lines,
  })
}

it('구매와 강화·소모 재료를 한 번씩만 원가에 반영하고 백업과 CSV에 단가·수량을 남긴다', () => {
  const data = create([potential, trace])
  const expected = 3_425_000_000n
  expect(data.transactions).toHaveLength(3)
  expect(calculate(data)).toMatchObject({
    balance: -expected,
    heldCost: expected,
    investment: expected,
    expenses: 0n,
    realized: 0n,
  })
  expect(data.transactions[2]).toMatchObject({
    amount: '25000000',
    costLine: { unitPrice: '2500', quantity: '10000' },
    itemId: data.items[0].id,
  })
  expect(parseBackup(exportBackup(data))).toEqual(data)
  expect(exportCsv(data)).toContain('"2500","10000"')
})

it('같은 항목이라도 단가가 다르면 별개로 두고 같은 단가는 한 번의 등록 안에서만 합친다', () => {
  const data = create([trace, { ...trace, quantity: '10,000' }, { ...trace, unitPrice: '5000' }])
  expect(data.transactions.slice(1).map((tx) => tx.costLine)).toEqual([
    { unitPrice: '2500', quantity: '20000' },
    { unitPrice: '5000', quantity: '10000' },
  ])
  expect(data.transactions.slice(1).map((tx) => tx.amount)).toEqual(['50000000', '50000000'])
  expect(lineAmount({ ...trace, unitPrice: '999999999999999', quantity: '1000000000000000' })).toBe(
    999999999999999000000000000000n,
  )
})

it('이전 후 추가 비용은 새 소유자가 부담하고 원화·포인트를 메소 매각 손익에 섞지 않는다', () => {
  const data = create([potential])
  const owner = register(data, '이월')
  const itemId = data.items[0].id
  record(data, 'itemTransfer', '0', { itemId, toCharacterId: owner.id, occurredAt: day(2) })
  const args = {
    itemId,
    characterId: owner.id,
    occurredAt: day(3),
    lines: [
      trace,
      { ...trace, currency: 'MP' as const, unitPrice: '100', quantity: '3' },
      { ...trace, currency: 'KRW' as const, unitPrice: '500', quantity: '5' },
    ],
  }
  expect(() => saveEquipmentCosts(data, { ...args, characterId: data.characters[0].id })).toThrow(/보유/)
  const next = saveEquipmentCosts(data, args)
  expect(calculate(next, { characterId: owner.id })).toMatchObject({
    heldCost: 3425000000n,
    investment: 25000000n,
    balance: -25000000n,
    mp: -300n,
    cash: 2500n,
  })
  record(next, 'sale', eok(40), {
    itemId,
    characterId: owner.id,
    accountId: owner.accountId,
    occurredAt: day(4),
    fee: eok(1),
  })
  expect(calculate(validate(next))).toMatchObject({
    heldCost: 0n,
    realized: 475000000n,
    cash: 2500n,
    mp: -300n,
  })
  expect(() => saveEquipmentCosts(next, { ...args, occurredAt: day(5) })).toThrow(/매각/)
})

it('추가 비용 수정은 원 거래의 소유자와 식별자를 유지하고 수량과 통화를 다시 계산한다', () => {
  const data = create([trace])
  const tx = data.transactions[1]
  const next = updateCostLine(data, tx, { ...trace, quantity: '2', currency: 'KRW' }, day(2))
  expect(next.transactions[1]).toMatchObject({
    id: tx.id,
    itemId: tx.itemId,
    characterId: tx.characterId,
    createdAt: tx.createdAt,
    occurredAt: day(2),
    amount: '5000',
    currency: 'KRW',
  })
  expect(calculate(next)).toMatchObject({ cash: 5000n, heldCost: 3000000000n, balance: -3000000000n })
  expect(tx.amount).toBe('25000000')
  expect(() => updateCostLine(next, next.transactions[1], trace, day(0))).toThrow(/취득/)
})

it('무상 취득과 기존 강화는 유지하고 오류가 있는 일괄 입력은 원본 전체를 보존한다', () => {
  const data = fixture()
  const base = {
    characterId: data.characters[0].id,
    occurredAt: day(1),
    purchase: { ...purchase, amount: '0' },
    lines: [],
  }
  const free = saveEquipmentCosts(data, base)
  record(free, 'enhance', '123', { itemId: free.items[0].id })
  expect(calculate(parseBackup(exportBackup(free))).heldCost).toBe(123n)
  for (const invalid of [
    { quantity: '0' },
    { unitPrice: '0' },
    { quantity: '1.1' },
    { unitPrice: '1' + '0'.repeat(29), quantity: '10' },
  ]) {
    expect(() =>
      saveEquipmentCosts(data, { ...base, lines: [potential, { ...trace, ...invalid }] }),
    ).toThrow()
  }
  expect(data.items).toHaveLength(0)
  expect(data.transactions).toHaveLength(0)
  const bad = create([trace])
  bad.transactions[1].amount = '1'
  expect(() => validate(bad)).toThrow(/단가/)
  bad.transactions[1].amount = '25000000'
  bad.transactions[0].costLine = { unitPrice: eok(30), quantity: '1' }
  expect(() => validate(bad)).toThrow(/장비 추가 비용/)
})
