import { describe, expect, it } from 'vitest'
import { exportBackup, parseBackup } from '../../src/database'
import { sampleData } from '../../src/domain/demo'
import { calculate } from '../../src/domain/ledger'
import { formatAmount, parseAmount } from '../../src/domain/money'
import { ManualDataProvider, mapProfile } from '../../src/providers/manual'
import { fixture, record } from './ledger-fixtures'

describe('정수 입력과 표시', () => {
  it.each([
    ['100억', '10000000000'],
    ['1억 5000만', '150000000'],
    ['1,500,000,000', '1500000000'],
    ['15억', '1500000000'],
    ['1억 15만 2', '100150002'],
    ['0', '0'],
    ['  9,007,199,254,740,993  ', '9007199254740993'],
    ['9'.repeat(30), '9'.repeat(30)],
  ])('%s를 정확히 변환하고 쉼표 포맷을 다시 읽는다', (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected)
    expect(parseAmount(formatAmount(expected))).toBe(expected)
  })

  it('부호와 단위를 보존해 표시하고 모호한 수나 범위를 넘은 입력을 거부한다', () => {
    expect(formatAmount(-100150002n, 'compact')).toBe('-1억 15만 2')
    expect(formatAmount(0n, 'compact')).toBe('0')
    for (const raw of [
      '',
      ' ',
      '-300',
      '+500',
      '1.5억',
      '1.5',
      '2억 4억',
      '1만 2억',
      '만',
      '1억 10000만',
      '1억 10000',
      '1,0000',
      '1 500',
      '1e10',
      'NaN',
      'Infinity',
      '9'.repeat(31),
    ]) {
      expect(() => parseAmount(raw)).toThrow()
    }
  })
})

it('실제 데모 장부는 독립적으로 복원되며 평가·매각·미평가가 모두 표시된다', () => {
  const d = sampleData()
  const restored = parseBackup(exportBackup(d))
  expect(restored.profile.demo).toBe(true)
  expect(calculate(restored)).toEqual(calculate(d))
  expect(calculate(d)).toMatchObject({
    realized: 600000000n,
    unrealized: 2000000000n,
    unvalued: 1,
  })
})

it('수동 프로필 반영 시 UUID와 계정, 거래 관계 및 장비 이력은 유지된다', async () => {
  const data = fixture()
  const old = data.characters[0]
  record(data, 'boss', '10')
  const provider = new ManualDataProvider(
    { name: '바뀐 이름', job: '전사', world: old.world, level: 200 },
    [{ name: '표시용 장비', slot: '무기' }],
  )
  const snapshot = await provider.read()
  data.characters[0] = mapProfile(old, snapshot)
  snapshot.profile.name = '다른 이름'
  expect((await provider.read()).profile.name).toBe('바뀐 이름')
  expect(data.characters[0]).toMatchObject({ id: old.id, accountId: old.accountId, name: '바뀐 이름' })
  expect(calculate(data, { characterId: old.id }).income).toBe(10n)
  expect(data.items).toHaveLength(0)
})
