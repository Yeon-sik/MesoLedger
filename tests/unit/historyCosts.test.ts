import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { exportBackup, mergeBackup, parseBackup } from '../../src/database/backup'
import { calculate } from '../../src/domain/ledger'
import { validate } from '../../src/domain/validation'
import { ExpenseBreakdown } from '../../src/features/entries/ExpenseBreakdown'
import { TransactionAmount } from '../../src/features/entries/TransactionList'
import { saveEquipmentCosts, updateCostLine } from '../../src/features/entries/equipmentCosts'
import {
  historyCandidateLookup,
  historyCandidates,
  saveHistoryCosts,
  type HistoryEvent,
} from '../../src/features/entries/historyCosts'
import { portfolio } from '../../src/features/entries/portfolio'
import { day, fixture, item, record, register } from './ledger-fixtures'

const event: HistoryEvent = {
  fingerprint: 'a'.repeat(64),
  name: '유월',
  world: '별빛',
  target: '가상장비',
  occurredAt: day(2),
  category: '잠재능력',
  description: '재설정',
}
function book() {
  const data = fixture()
  const owner = data.characters[0].id
  const { itemId } = item(data)
  record(data, 'purchase', '100', { itemId, occurredAt: day(1) })
  return { data, owner, row: { event, itemId, amount: '1,200' } }
}

it('1만 건의 서로 다른 강화 시각이 같은 소유 기간이면 장부를 한 번만 훑고 후보를 재사용한다', () => {
  const { data, owner } = book()
  const at = Date.parse(event.occurredAt)
  for (let i = 0; i < 10000; i++) {
    record(data, 'other', '10', { description: String(i), occurredAt: day(1), createdAt: day(1) })
  }
  let scans = 0
  data.transactions = new Proxy(data.transactions, {
    get(target, key, receiver) {
      if (key === '0') scans++
      return Reflect.get(target, key, receiver)
    },
  })
  const find = historyCandidateLookup(data, owner)
  const results = new Set(
    Array.from({ length: 10000 }, (_, i) =>
      find({ ...event, occurredAt: new Date(at + i * 1000).toISOString() }),
    ),
  )
  expect(scans).toBe(1)
  expect([...results]).toEqual([data.items])
})

it('조회 중 이전·재취득·판매 경계를 구별하며 캐시로 캐릭터·월드 검사를 건너뛰지 않는다', () => {
  const { data, owner, row } = book()
  const other = register(data, '이월')
  const itemId = row.itemId
  // Backfilled transfer entries can be out of chronological order.
  record(data, 'sale', '100', { itemId, occurredAt: day(5) })
  record(data, 'itemTransfer', '0', { itemId, toCharacterId: other.id, occurredAt: day(3) })
  record(data, 'itemTransfer', '0', {
    itemId,
    characterId: other.id,
    accountId: other.accountId,
    toCharacterId: owner,
    occurredAt: day(4),
  })
  const find = historyCandidateLookup(data, owner)
  const incoming = historyCandidateLookup(data, other.id)
  expect(find({ ...event, occurredAt: day(5) })).toEqual([])
  expect(find({ ...event, occurredAt: day(4) })).toEqual(data.items)
  expect(find({ ...event, occurredAt: day(3) })).toEqual([])
  expect(incoming({ ...event, occurredAt: day(3), name: other.name })).toEqual(data.items)
  expect(find(event)).toEqual(data.items)
  expect(find({ ...event, world: '다른 월드' })).toEqual([])
  expect(find({ ...event, name: other.name })).toEqual([])
  expect(find({ ...event, occurredAt: day(0) })).toEqual([])
})

it('기존 장비에 실제 입력한 메소를 한 번만 더하고 백업·복원·병합 후에도 원본을 식별한다', () => {
  const { data, owner, row } = book()
  const saved = saveHistoryCosts(data, owner, [row])
  expect(data.transactions).toHaveLength(1)
  expect(saved.transactions[1]).toMatchObject({
    type: 'enhance',
    characterId: owner,
    accountId: data.characters[0].accountId,
    itemId: row.itemId,
    enhanceFingerprint: event.fingerprint,
    occurredAt: event.occurredAt,
    currency: 'MESO',
    amount: '1200',
    costLine: { quantity: '1', unitPrice: '1200' },
  })
  expect(calculate(saved)).toMatchObject({
    investment: 1300n,
    balance: -1300n,
    heldCost: 1300n,
    expenses: 0n,
  })
  const restored = parseBackup(exportBackup(saved))
  expect(mergeBackup(saved, restored)).toEqual(saved)
  expect(() => saveHistoryCosts(restored, owner, [{ ...row, amount: '2억' }])).toThrow(/이미 등록/)
  const separatelyImported = saveHistoryCosts(data, owner, [{ ...row, amount: '3억' }])
  expect(() => mergeBackup(saved, separatelyImported)).toThrow(/이미 등록/)
})

it('같은 초에 같은 강화가 여러 번 있어도 서로 다른 시도만 일괄 등록한다', () => {
  const { data, owner, row } = book()
  const next = { ...row, event: { ...event, fingerprint: 'b'.repeat(64) } }
  const saved = saveHistoryCosts(data, owner, [row, next])
  expect(saved.transactions).toHaveLength(3)
  expect(calculate(saved).heldCost).toBe(2500n)
  expect(() => saveHistoryCosts(data, owner, [row, { ...row, amount: '0' }])).toThrow(/이미 등록/)
  const manual = { ...saved.transactions[2], enhanceFingerprint: undefined }
  for (const pair of [
    [manual, saved.transactions[1]],
    [saved.transactions[1], manual],
  ]) {
    expect(() => validate({ ...data, transactions: [...data.transactions, ...pair] })).toThrow(
      /동일한 거래/,
    )
  }
})

it('가격을 모르는 사용 이력은 별도 표시하고 0원 비용으로 합산하지 않으며 나중에 실제 비용으로 수정할 수 있다', () => {
  const { data, owner, row } = book()
  const saved = saveHistoryCosts(data, owner, [{ ...row, amount: '0' }])
  const tx = saved.transactions[1]
  expect(tx.costLine).toEqual({ quantity: '1', unitPrice: '0' })
  expect(calculate(saved)).toMatchObject({
    balance: -100n,
    heldCost: 100n,
    outflow: 100n,
    investment: 100n,
  })
  expect(renderToStaticMarkup(createElement(TransactionAmount, { data: saved, tx }))).toContain(
    '사용 기록만',
  )
  const asset = portfolio(saved).assets[0]
  const card = renderToStaticMarkup(createElement(ExpenseBreakdown, { data: saved, asset }))
  expect(card).toContain('사용 기록만 1건')
  expect(card).not.toContain('메소 추가 비용')
  const line = {
    category: event.category,
    unitPrice: '2만',
    quantity: '1',
    currency: 'MESO' as const,
    description: '',
  }
  const edited = updateCostLine(saved, tx, line, day(2))
  expect(edited.transactions[1]).toMatchObject({
    id: tx.id,
    amount: '20000',
    enhanceFingerprint: event.fingerprint,
  })
  expect(calculate(edited).heldCost).toBe(20100n)
  expect(() => saveHistoryCosts(edited, owner, [row])).toThrow(/이미 등록/)
  const copy = saveEquipmentCosts(edited, {
    characterId: owner,
    occurredAt: day(3),
    itemId: row.itemId,
    lines: [line],
  })
  expect(copy.transactions[2].enhanceFingerprint).toBeUndefined()
})

it('수동 0원 강화나 조작된 사용 이력은 복원 검증에서도 거부한다', () => {
  const { data, owner, row } = book()
  const saved = saveHistoryCosts(data, owner, [{ ...row, amount: '0' }])
  for (const patch of [
    { enhanceFingerprint: undefined },
    { enhanceFingerprint: 'not-a-digest' },
    { costLine: undefined },
    { costLine: { quantity: '2', unitPrice: '0' } },
    { costLine: { quantity: '0', unitPrice: '1' } },
    { currency: 'KRW' },
    { type: 'purchase' },
    { auctionFingerprint: event.fingerprint },
    { amount: '100', costLine: undefined },
  ]) {
    const changed = { ...saved.transactions[1], ...patch }
    expect(() => validate({ ...data, transactions: [...data.transactions, changed] })).toThrow()
  }
})

it('사용 기록만 남긴 재화는 가격이 있는 비용과 섞지 않고 항목별 기록 건수로 표시한다', () => {
  const { data, owner, row } = book()
  const rows = ['블랙 큐브', '잠재능력', '블랙 큐브', '블랙 큐브'].map((category, i) => ({
    ...row,
    amount: i === 3 ? '5200' : '0',
    event: { ...event, category, fingerprint: String(i).repeat(64) },
  }))
  const saved = saveHistoryCosts(data, owner, rows)
  const asset = portfolio(saved).assets[0]
  expect(asset.additions).toBe(5200n)
  const card = renderToStaticMarkup(createElement(ExpenseBreakdown, { data: saved, asset }))
  expect(card).toContain('사용 기록만 3건')
  expect(card).toContain('블랙 큐브 · 2건')
  expect(card).toContain('잠재능력 · 1건')
  expect(card).toContain('메소 추가 비용')
  expect(card).toContain('5,200')
})

it('동일 이름 장비를 모두 후보로 보여 주고 이전·판매 전후의 실제 소유자를 검증한다', () => {
  const { data, owner, row } = book()
  const other = register(data, '이월')
  const otherItem = item(data)
  record(data, 'purchase', '200', { ...otherItem, occurredAt: day(1) })
  record(data, 'itemTransfer', '0', { itemId: row.itemId, toCharacterId: other.id, occurredAt: day(3) })
  record(data, 'sale', '2000', {
    itemId: row.itemId,
    characterId: other.id,
    accountId: other.accountId,
    occurredAt: day(5),
  })
  expect(historyCandidates(data, owner, event)).toEqual(data.items)
  const later = { ...event, occurredAt: day(4) }
  expect(historyCandidates(data, owner, later)).toEqual([data.items[1]])
  expect(() => saveHistoryCosts(data, owner, [{ ...row, event: later }])).toThrow(/보유/)
  const transferred = { ...later, name: other.name, world: undefined }
  expect(historyCandidates(data, other.id, transferred)).toEqual([data.items[0]])
  const sold = { ...transferred, occurredAt: day(6) }
  expect(historyCandidates(data, other.id, sold)).toEqual([])
  expect(() => saveHistoryCosts(data, other.id, [{ ...row, event: sold }])).toThrow(/매각/)
  const saved = saveHistoryCosts(data, other.id, [{ ...row, event: transferred }])
  expect(calculate(saved).realized).toBe(700n)
  expect(saved.transactions.at(-1)?.accountId).toBe(other.accountId)
  expect(() => saveHistoryCosts(saved, owner, [{ ...row, itemId: otherItem.itemId }])).toThrow(/이미 등록/)
})

it('데모·보관·불일치 캐릭터와 미래·취득 전·이름이 비슷한 다른 장비를 허용하지 않는다', () => {
  const { data, owner, row } = book()
  for (const patch of [
    { name: '유월이' },
    { world: '다른 월드' },
    { target: '가상 장비 2' },
    { occurredAt: '잘못된 시각' },
    { occurredAt: day(0) },
    { occurredAt: new Date(Date.now() + 86400000).toISOString() },
  ]) {
    const invalid = { ...event, ...patch }
    expect(historyCandidates(data, owner, invalid)).toEqual([])
    expect(() => saveHistoryCosts(data, owner, [{ ...row, event: invalid }])).toThrow()
  }
  for (const blocked of [
    { ...data, profile: { ...data.profile, demo: true } },
    { ...data, characters: [{ ...data.characters[0], archived: true }] },
  ]) {
    expect(historyCandidates(blocked, owner, event)).toEqual([])
    expect(() => saveHistoryCosts(blocked, owner, [row])).toThrow(/활성 캐릭터/)
  }
})

it('금액 누락과 잘못된 이력은 전체를 거절하고 원본 장부를 바꾸지 않는다', () => {
  const { data, owner, row } = book()
  const before = structuredClone(data)
  expect(() => saveHistoryCosts(data, owner, [])).toThrow()
  for (const amount of ['', ' ', '-1', '0만', '1.25']) {
    expect(() => saveHistoryCosts(data, owner, [{ ...row, amount }])).toThrow()
  }
  for (const patch of [
    { fingerprint: '' },
    { category: '' },
    { category: 'a'.repeat(51) },
    { description: 'b'.repeat(1001) },
  ]) {
    const invalid = { ...event, fingerprint: 'b'.repeat(64), ...patch }
    expect(() => saveHistoryCosts(data, owner, [row, { ...row, event: invalid }])).toThrow()
  }
  expect(data).toEqual(before)
})
