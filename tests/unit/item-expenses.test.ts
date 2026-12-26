import { expect, it } from 'vitest'
import { fixture, record, register } from './ledger-fixtures'
import { exportBackup, parseBackup } from '../../src/database/backup'
import { calculate } from '../../src/domain/ledger'
import { validate } from '../../src/domain/validation'
it('아이템 지출은 캐릭터와 통화별로 한 번만 반영하고 백업에 보존한다', () => {
  const data = fixture()
  const other = register(data, '부캐')
  const costLine = { unitPrice: '2000', quantity: '3' }
  record(data, 'expense', '6000', { category: '기타 아이템', expenseName: '직접 입력한 재료', costLine })
  record(data, 'expense', '6000', {
    category: '캐시 아이템',
    expenseName: '패스 포인트',
    currency: 'MP',
    costLine,
  })
  record(data, 'cash', '6000', {
    category: '캐시 아이템',
    expenseName: '코디 패키지',
    currency: 'KRW',
    costLine,
  })
  expect(parseBackup(exportBackup(data))).toEqual(data)
  expect(calculate(data)).toMatchObject({
    balance: -6000n,
    expenses: 6000n,
    mp: -6000n,
    cash: 6000n,
    heldCost: 0n,
    investment: 0n,
  })
  expect(calculate(data, { characterId: other.id })).toMatchObject({
    balance: 0n,
    expenses: 0n,
    mp: 0n,
    cash: 0n,
  })
  data.transactions[0].amount = '1'
  expect(() => validate(data)).toThrow(/단가/)
})
