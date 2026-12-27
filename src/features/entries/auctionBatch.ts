import { format, parseISO } from 'date-fns'
import type { Data } from '../../domain/model'
import { parseAmount } from '../../domain/money'
import { dateValue } from './controls'
import { saveEquipmentCosts } from './equipmentCosts'
import { auctionPrice, classifyAuction, saveAuctionExpense, type AuctionKind } from './auctionItems'
import type { Receipt } from './auctionOcr'

export type BatchRow = {
  source: Receipt
  name: string
  slot: string
  day: string
  quantity: string
  amount: string
  fee: string
  world: boolean
  perUnit: boolean
  enabled: boolean
  override?: AuctionKind
}
export function initialRow(source: Receipt): BatchRow {
  const { name, slot, day, amount, world } = source
  return {
    source,
    name,
    slot,
    day,
    amount,
    world,
    quantity: source.quantity ?? '1',
    fee: '',
    perUnit: false,
    enabled: !source.unverified,
  }
}

function key(name: string, day: string, total: string, quantity: string) {
  return JSON.stringify([name.normalize('NFKC').replace(/\s/g, '').toLowerCase(), day, total, quantity])
}

export function purchaseIndex(data: Data, owner: string) {
  const purchases = new Set<string>()
  const items = new Map(data.items.map((i) => [i.id, i.name]))
  for (const t of data.transactions) {
    if (t.characterId !== owner || t.currency !== 'MESO') continue
    const name = t.type === 'purchase' && t.itemId ? items.get(t.itemId) : t.expenseName
    if (!name) continue
    purchases.add(
      key(name, format(parseISO(t.occurredAt), 'yyyy-MM-dd'), t.amount, t.costLine?.quantity ?? '1'),
    )
    if (t.auctionFingerprint) purchases.add(t.auctionFingerprint)
  }
  return purchases
}

export function isRecorded(
  index: Set<string>,
  source: Receipt,
  name: string,
  day: string,
  total: string,
  quantity: string,
) {
  return (
    !!(source.fingerprint && index.has(source.fingerprint)) || index.has(key(name, day, total, quantity))
  )
}

// Bind only the new purchase or expense. Its companion MP charge is not a second purchase.
export function markPurchase(next: Data, first: number, source: Receipt): Data {
  if (source.fingerprint) next.transactions[first].auctionFingerprint = source.fingerprint
  return next
}

type Review = {
  row: BatchRow
  kind?: AuctionKind
  total?: string
  unitPrice?:string
  error?: string
  duplicate?: string
}

export function reviewBatch(
  data: Data,
  owner: string,
  rows: BatchRow[],
  index = purchaseIndex(data, owner),
): Review[] {
  const seen = new Set<string>()
  return rows.map((row): Review => {
    const { name, day, source, slot, amount, perUnit } = row
    if (source.unverified) return { row, error: '구매 완료 미확인' }
    const kind = row.override ?? classifyAuction(name, data, owner, !!source.memo && name === source.name)
    if (source.fingerprint && index.has(source.fingerprint)) return { row, kind, duplicate: '이미 등록됨' }
    if (source.fingerprint && seen.has(source.fingerprint)) return { row, kind, duplicate: '목록 내 중복' }
    try {
      if (!name.trim() || !day || !amount.trim()) throw Error('이름과 구매일, 금액을 확인하세요.')
      dateValue(day + 'T00:00:00')
      const quantity = kind === '장비' ? '1' : parseAmount(row.quantity)
      const { total,unitPrice } = auctionPrice(amount, quantity, kind !== '장비' && perUnit)
      if (isRecorded(index, source, name, day, total, quantity))
        return { row, kind, duplicate: '이미 등록됨' }
      if (isRecorded(seen, source, name, day, total, quantity))
        return { row, kind, duplicate: '목록 내 중복' }
      if (name.trim().length > (kind === '장비' ? 40 : 100)) throw Error('아이템명이 너무 깁니다.')
      if (!kind) throw Error('분류를 선택하세요.')
      if (kind === '장비' && !slot.trim()) throw Error('장비 부위를 입력하세요.')
      if (row.world && row.fee.trim()) parseAmount(row.fee)
      if (row.enabled) {
        seen.add(key(name, day, total, quantity))
        if (source.fingerprint) seen.add(source.fingerprint)
      }
      return { row, kind, total,unitPrice }
    } catch (error) {
      return { row, kind, error: error instanceof Error ? error.message : '입력값을 확인하세요.' }
    }
  })
}

export function saveAuctionBatch(data: Data, owner: string, rows: BatchRow[]) {
  if (!data.characters.some((c) => c.id === owner && !c.archived)) throw Error('활성 캐릭터를 선택하세요.')
  let next = data
  for (const [i, { row, kind, error, duplicate, total }] of reviewBatch(data, owner, rows).entries()) {
    if (!row.enabled || row.source.unverified || duplicate) continue
    if (error || !kind || !total) throw Error(i + 1 + '행 · ' + error)
    const { name, slot, source, world, fee, day } = row
    const when = day + 'T00:00:00'
    const first = next.transactions.length
    if (kind === '장비') {
      next = saveEquipmentCosts(next, {
        characterId: owner,
        occurredAt: dateValue(when),
        purchase: { name, slot, amount: total, world, memo: source.memo },
        lines:
          world && fee.trim() && parseAmount(fee) !== '0'
            ? [
                {
                  category: '월드통합 관세',
                  currency: 'MP',
                  quantity: '1',
                  unitPrice: fee,
                  description: '',
                },
              ]
            : [],
      })
    } else {
      const form = new FormData()
      form.set('when', when)
      form.set('expenseName', name)
      next = saveAuctionExpense(next, form, { ...row, kind, characterId: owner, memo: '' })
    }
    next = markPurchase(next, first, source)
  }
  if (next === data) throw Error('새로 등록할 구매 내역이 없습니다.')
  return next
}
