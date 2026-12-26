import { expect, test } from 'vitest'
import { calculate } from '../../src/domain/ledger'
import { dateInput } from '../../src/features/entries/controls'
import {
  filterRows,
  latestCategory,
  lookup,
  ownedAt,
  previewSale,
  previousEntry,
} from '../../src/features/entries/transactions'
import { day, eok, fixture, item, record, register } from './ledger-fixtures'

test('sale preview follows original cost across owners and matches the posted sale', () => {
  const data = fixture()
  const recipient = register(data, '부캐')
  const asset = item(data)
  record(data, 'purchase', eok(100), asset)
  record(data, 'enhance', eok(20), asset)
  record(data, 'itemTransfer', '0', { ...asset, toCharacterId: recipient.id })
  const before = ownedAt(data, data.characters[0].id, dateInput(day(1)))
  expect(before[0].cost).toBe(BigInt(eok(100)))
  const held = ownedAt(data, recipient.id, dateInput(day(4)))
  const preview = previewSale('90억', '5억', held[0].cost)
  expect(preview).toEqual({ proceeds: 8500000000n, realized: -3500000000n, invalidFee: false })
  const sale = record(data, 'sale', eok(90), {
    ...asset,
    fee: eok(5),
    characterId: recipient.id,
    accountId: recipient.accountId,
  })
  expect(calculate(data).realized).toBe(preview.realized)
  expect(ownedAt(data, recipient.id, dateInput(day(5)))).toHaveLength(0)
  expect(ownedAt(data, recipient.id, dateInput(day(4)), sale)[0].cost).toBe(held[0].cost)
})

test('invalid or missing amounts leave the preview empty, a zero net sale is valid', () => {
  expect(previewSale('', '0', 2n).realized).toBeNull()
  expect(previewSale('1.5억', '0', 1n).proceeds).toBeNull()
  expect(previewSale('100', '101', 2n)).toEqual({ invalidFee: true, proceeds: null, realized: null })
  expect(previewSale('100', '100', 2n)).toEqual({ invalidFee: false, proceeds: 0n, realized: -2n })
  expect(previewSale('9007199254740993', '1').proceeds).toBe(9007199254740992n)
  expect(previewSale('100', '10').realized).toBeNull()
})

test('reuse takes the latest matching character, type, category, currency and item', () => {
  const data = fixture()
  const character = data.characters[0].id
  const boss = record(data, 'boss', eok(3), { category: '진 힐라' })
  record(data, 'boss', eok(1), { category: '진 힐라', occurredAt: day(0) })
  record(data, 'boss', eok(2), { category: '스우' })
  record(data, 'boss', '1', { category: '진 힐라', characterId: register(data, '부캐').id })
  expect(previousEntry(data, character, 'boss', 'MESO', '진 힐라')).toBe(boss)
  expect(latestCategory(data, 'boss', character)).toBe('스우')
  expect(previousEntry(data, character, 'expense', 'MESO', '진 힐라')).toBeUndefined()
  expect(previousEntry(data, character, 'boss', 'MP', '진 힐라')).toBeUndefined()
  const asset = item(data)
  const upgrade = record(data, 'enhance', '1', asset)
  record(data, 'enhance', '2', item(data))
  expect(previousEntry(data, character, 'enhance', 'MESO', '', asset.itemId)).toBe(upgrade)
})

test('transaction search accepts compact and formatted amounts alongside free text', () => {
  const data = fixture()
  const exact = record(data, 'boss', '150000000')
  const other = record(data, 'hunt', '1500000000', { description: '재획' })
  const rows = (search: string) =>
    filterRows(data, lookup(data), {
      search,
      from: '',
      to: '',
      character: '',
      account: '',
      type: '',
      currency: '',
      sort: 'recent',
    })
  expect(rows('1억 5000만')).toEqual([exact])
  expect(rows('1억 5,000만 메소')).toEqual([exact])
  expect(rows('150,000,000')).toEqual([exact])
  expect(rows('재획')).toEqual([other])
  expect(rows('ㅈㅎ')).toContain(other)
  expect(rows('1억 5000만 원')).toEqual([])
  expect(rows('150,000,000 MP')).toEqual([])
})
