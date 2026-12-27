import { expect, it } from 'vitest'
import { fixture, register } from './ledger-fixtures'
import { exportCsv } from '../../src/database/csv'
import { calculate } from '../../src/domain/ledger'
import { validate } from '../../src/domain/validation'
import { exportBackup, parseBackup } from '../../src/database/backup'
import { initialRow, reviewBatch, saveAuctionBatch } from '../../src/features/entries/auctionBatch'

const base = {
  day: '2025-10-10',
  amount: '120,000',
  world: false,
  preview: 'data:image/png;base64,not-stored',
  memo: '',
  slot: '',
}
const staff = initialRow({
  ...base,
  name: '제네시스 스태프',
  slot: '무기',
  memo: '18성',
  world: true,
  fingerprint: 'a'.repeat(64),
})
const potion = initialRow({ ...base, name: '재물 획득의 비약', quantity: '3' })
const cash = initialRow({ ...base, name: '메이플 로얄 스타일', world: true })
const material = initialRow({ ...base, name: '솔 에르다 조각' })
it('일괄 저장한 장비와 일반 지출, 관세를 백업 복원하고 같은 캡처를 제외한다', () => {
  const data = fixture(),
    owner = data.characters[0].id
  const rows = [
    { ...staff, fee: '200' },
    potion,
    { ...cash, fee: '150' },
    material,
    { ...staff },
    { ...potion, name: '재물획득의비약' },
  ]
  const saved = saveAuctionBatch(data, owner, rows)
  validate(saved)
  const backup = exportBackup(saved)
  expect(backup).not.toContain(base.preview)
  const restored = parseBackup(backup)
  expect(restored.transactions).toHaveLength(6)
  expect(restored.items).toHaveLength(1)
  expect(calculate(restored)).toMatchObject({
    balance: -480000n,
    mp: -350n,
    expenses: 360000n,
    heldCost: 120000n,
    cash: 0n,
  })
  expect(reviewBatch(restored, owner, rows).every((r) => r.duplicate)).toBe(true)
  expect(() => saveAuctionBatch(restored, owner, rows)).toThrow(/새로 등록/)
  expect(data.transactions).toHaveLength(0)
})
it('캐릭터·날짜·수량·금액을 구분하고 이전 방식의 장비와 이미 보정한 캡처도 감지한다', () => {
  const data = fixture(),
    owner = data.characters[0].id
  const other = register(data, '두번째')
  const saved = saveAuctionBatch(data, owner, [staff, potion])
  const rows = [
    { ...staff, name: '다른 OCR 결과' },
    initialRow({ ...base, name: staff.name, slot: '무기' }),
    { ...potion, quantity: '2' },
    { ...potion, day: '2025-10-11' },
    { ...potion, amount: '15만' },
  ]
  expect(reviewBatch(saved, owner, rows).map((r) => !!r.duplicate)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ])
  expect(reviewBatch(saved, other.id, [staff, potion]).map((r) => !!r.duplicate)).toEqual([false, false])
  expect(saveAuctionBatch(saved, owner, [staff, material]).transactions).toHaveLength(3)
})
it('잘못된 행은 부분 저장하지 않고 사용자가 제외한 행과 판매 내역은 건너뛴다', () => {
  const data = fixture(),
    owner = data.characters[0].id
  const bad = { ...material, amount: '?' }
  expect(() => saveAuctionBatch(data, owner, [staff, bad])).toThrow(/2행/)
  expect(data.items).toHaveLength(0)
  const saved = saveAuctionBatch(data, owner, [
    { ...bad, enabled: false },
    { ...staff, source: { ...staff.source, unverified: true } },
    { ...potion, enabled: false },
    potion,
  ])
  expect(saved.transactions).toHaveLength(1)
  expect(saved.transactions[0].expenseName).toBe(potion.name)
})

it('같은 이름과 총액도 수량이 다르면 별도 묶음으로 보존하고 단가 입력은 한 번만 곱한다', () => {
  const data = fixture(),
    owner = data.characters[0].id
  const rows = [
    { ...material, amount: '100', quantity: '3' },
    { ...material, amount: '100', quantity: '4' },
    { ...potion, amount: '20', quantity: '10', perUnit: true, world: true, fee: '10' },
  ]
  const saved = parseBackup(exportBackup(saveAuctionBatch(data, owner, rows)))
  expect(saved.transactions.map((t) => [t.amount, t.costLine?.quantity, t.costLine?.unitPrice])).toEqual([
    ['100', '3', undefined],
    ['100', '4', '25'],
    ['200', '10', '20'],
    ['10', '1', '10'],
  ])
  expect(calculate(saved)).toMatchObject({ expenses: 400n, mp: -10n })
  expect(exportCsv(saved)).toContain('"솔 에르다 조각","","3"')
  expect(reviewBatch(saved, owner, rows).every((r) => r.duplicate)).toBe(true)
  saved.transactions[0].costLine!.quantity = '0'
  expect(() => validate(saved)).toThrow(/묶음/)
})
