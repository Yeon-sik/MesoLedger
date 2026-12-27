import { expect, it } from 'vitest'
import {
  auctionPrice,
  auctionSuggestion,
  classifyAuction,
  saveAuctionExpense,
  splitAuctionName,
} from '../../src/features/entries/auctionItems'
import { catalog } from '../../src/features/entries/expenseCatalog'
import { calculate } from '../../src/domain/ledger'
import { validate } from '../../src/domain/validation'
import { fixture, register } from './ledger-fixtures'

it('추천 목록 전체와 OCR 공백·약칭·강화 표시를 분류한다', () => {
  const data = fixture(),
    owner = data.characters[0].id
  for (const [kind, groups] of Object.entries(catalog)) {
    for (const name of Object.values(groups).flat()) {
      const expected = name.startsWith('금고 티켓 교환권') ? '소비 아이템' : kind
      expect(classifyAuction(name, data, owner), name).toBe(expected)
    }
  }
  expect(classifyAuction('금고티켓 교환권', data, owner)).toBe('소비 아이템')
  expect(classifyAuction('주흔', data, owner)).toBe('기타 아이템')
  expect(classifyAuction('여명의 가디언 엔젤 링', data, owner)).toBe('장비')
  expect(classifyAuction('카리아인 망토', data, owner)).toBe('캐시 아이템')
  expect(classifyAuction('미확인', data, owner, true)).toBe('장비')
  expect(classifyAuction('미확인', data, owner)).toBeUndefined()
  expect(classifyAuction('쥬니퍼베리 씨앗 오일', data, owner)).toBe('기타 아이템')
  expect(auctionSuggestion('재물 획득의 비악')).toBe('재물 획득의 비약')
  expect(auctionSuggestion('놀라운 긍정의 혼돈 주문서 50%')).toBeUndefined()
  expect(auctionSuggestion('빛급 아이템 결정')).toBeUndefined()
})
it('명시된 수량만 분리하고 총액과 단가의 정수 조건을 검사한다', () => {
  for (const name of ['주문의 흔적 ×1,000', '주문의 흔적 (1000개)', '주문의 흔적 1000개'])
    expect(splitAuctionName(name)).toEqual({ name: '주문의 흔적', quantity: '1000' })
  expect(splitAuctionName('경험치 4배 쿠폰 (30분)').quantity).toBeUndefined()
  expect(auctionPrice('12만', '3', false)).toEqual({ unitPrice: '40000', total: '120000' })
  expect(auctionPrice('12만', '3', true).total).toBe('360000')
  expect(auctionPrice('100', '3', false)).toEqual({ total: '100', unitPrice: undefined })
  expect(() => auctionPrice('1', '0', false)).toThrow(/0보다/)
})
it('캐시 코디의 경매장 구매는 메소, 관세는 연결된 MP 거래로 저장한다', () => {
  const data = fixture(),
    other = register(data, '부캐')
  const form = new FormData()
  form.set('expenseName', '달빛 고양이')
  form.set('when', '2025-10-10T00:00')
  const saved = saveAuctionExpense(data, form, {
    kind: '캐시 아이템',
    characterId: other.id,
    amount: '12만',
    quantity: '3',
    perUnit: false,
    world: true,
    fee: '400',
    memo: '테스트',
  })
  validate(saved)
  expect(saved.transactions).toHaveLength(2)
  expect(saved.transactions[1].relatedId).toBe(saved.transactions[0].id)
  expect(saved.transactions[0].costLine).toEqual({ quantity: '3', unitPrice: '40000' })
  expect(calculate(saved, { characterId: other.id })).toMatchObject({
    balance: -120000n,
    mp: -400n,
    heldCost: 0n,
    cash: 0n,
  })
  expect(classifyAuction('달빛 고양이', saved, other.id)).toBe('캐시 아이템')
  expect(classifyAuction('달빛 고양이', saved, data.characters[0].id)).toBeUndefined()
  expect(data.transactions).toHaveLength(0)
})
