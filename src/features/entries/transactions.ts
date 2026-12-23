import { format, parseISO, subWeeks } from 'date-fns'
import { calculate } from '../../domain/ledger'
import {
  uid,
  now,
  txLabels,
  type TxType,
  type Data,
  type Transaction,
  type Currency,
} from '../../domain/model'
import { parseAmount } from '../../domain/money'
import { field, dateValue } from './controls'

export type Draft = {
  edit?: Transaction
  copy?: Transaction
  type?: TxType
  itemId?: string
  characterId?: string
  category?: string
}

export const isMove = (type: TxType) => ['transfer', 'accountTransfer', 'itemTransfer'].includes(type)
export const isEquipment = (type: TxType) => ['enhance', 'sale', 'itemTransfer', 'discard'].includes(type)
export const noAmount = (type: TxType) => type === 'itemTransfer' || type === 'discard'
export const isConversion = (type: TxType) => type === 'charge' || type === 'exchange'
export const allowsMP = (type: TxType) =>
  ['expense', 'transfer', 'accountTransfer', 'opening', 'adjustment', 'exchange'].includes(type)
export const defaultCurrency = (type: TxType): Currency =>
  ['cash', 'charge', 'pcbang'].includes(type) ? 'KRW' : type === 'exchange' ? 'MP' : 'MESO'
export const converted = (currency: Currency) => (currency === 'MP' ? 'MESO' : 'MP')

/** A missed enhancement may be entered after a sale or a change of owner. */
export function ownedAt(data: Data, characterId: string, when: string, edit?: Transaction) {
  const time = parseISO(when).getTime()
  if (!Number.isFinite(time)) return []
  const transactions = data.transactions.filter((t) => Date.parse(t.occurredAt) <= time)
  const ledger = calculate({ ...data, transactions }, { characterId })
  const available = new Set(ledger.items.filter((i) => i.status === 'held').map((i) => i.id))
  if (edit?.itemId && edit.characterId === characterId) available.add(edit.itemId)
  return data.items.filter((i) => available.has(i.id))
}

export function latestCategory(data: Data, type: TxType) {
  let latest: Transaction | undefined
  for (const t of data.transactions) {
    if (t.type === type && (!latest || latest.updatedAt <= t.updatedAt)) latest = t
  }
  return latest?.category ?? ''
}

export function record(
  data: Data,
  form: FormData,
  draft: {
    type: TxType
    characterId: string
    currency: Currency
    amount: string
    toAmount: string
    fee: string
    edit?: Transaction
  },
): Data {
  const { type, characterId, currency, edit } = draft
  const character = data.characters.find((c) => c.id === characterId)
  if (!character) throw Error('캐릭터를 선택하세요.')
  const timestamp = now()
  const occurredAt = dateValue(field(form, 'when'), edit?.occurredAt)
  const amount = noAmount(type) ? '0' : parseAmount(draft.amount)
  if (!noAmount(type) && type !== 'purchase' && type !== 'opening' && !BigInt(amount)) {
    throw Error('0보다 큰 금액을 입력하세요.')
  }
  const tx: Transaction = {
    id: edit?.id ?? uid(),
    type,
    amount,
    currency,
    occurredAt,
    characterId,
    accountId: character.accountId,
    category: field(form, 'category'),
    description: field(form, 'description'),
    createdAt: edit?.createdAt ?? timestamp,
    updatedAt: timestamp,
  }
  if (field(form, 'relatedId')) tx.relatedId = field(form, 'relatedId')
  if (isMove(type)) tx.toCharacterId = field(form, 'destination')
  if (type === 'adjustment') tx.decrease = field(form, 'direction') === 'minus'
  if (type === 'sale') {
    tx.fee = parseAmount(draft.fee)
    if (BigInt(tx.fee) > BigInt(amount)) throw Error('수수료는 판매가보다 클 수 없습니다.')
  }
  if (isConversion(type)) {
    tx.toCurrency = converted(currency)
    tx.toAmount = parseAmount(draft.toAmount)
    if (!BigInt(tx.toAmount)) throw Error('받는 금액은 0보다 커야 합니다.')
  }
  let items = data.items
  if (isEquipment(type)) tx.itemId = field(form, 'item')
  if (type === 'purchase') {
    const id = edit?.type === 'purchase' && edit.itemId ? edit.itemId : uid()
    const item = { id, name: field(form, 'name'), slot: field(form, 'slot'), memo: field(form, 'memo') }
    if (!item.name || !item.slot) throw Error('아이템명과 장비 부위를 입력하세요.')
    items = edit?.type === 'purchase' ? items.map((i) => (i.id === id ? item : i)) : [...items, item]
    tx.itemId = id
  }
  // Record actual past weeks only. No recurring job, forecasts or partial commits.
  const count = !edit && type === 'boss' ? Number(field(form, 'count')) : 1
  if (!Number.isInteger(count) || count < 1 || count > 52) throw Error('반복 횟수는 1~52회로 입력하세요.')
  const batch = [tx]
  for (let i = 1; i < count; i++) {
    batch.push({ ...tx, id: uid(), occurredAt: subWeeks(parseISO(occurredAt), i).toISOString() })
  }
  if (
    count > 1 &&
    !window.confirm(
      format(parseISO(batch[count - 1].occurredAt), 'yyyy.MM.dd') +
        '부터 선택한 일시까지 매주 ' +
        txLabels[type] +
        '을 총 ' +
        count +
        '건 기록합니다. 저장할까요?',
    )
  )
    throw Error('반복 등록을 취소했습니다.')
  return {
    ...data,
    items,
    transactions: edit
      ? data.transactions.map((t) => (t.id === edit.id ? tx : t))
      : [...data.transactions, ...batch],
    settings: { ...data.settings, lastCharacterId: characterId, lastCategory: tx.category || undefined },
  }
}

export function removeTransaction(data: Data, tx: Transaction): Data {
  const purchase = tx.type === 'purchase'
  return {
    ...data,
    transactions: data.transactions.filter((t) => t.id !== tx.id),
    items: purchase ? data.items.filter((i) => i.id !== tx.itemId) : data.items,
    valuations: purchase ? data.valuations.filter((v) => v.itemId !== tx.itemId) : data.valuations,
  }
}

export function categoryOptions(data: Data) {
  const counts = new Map<string, number>()
  for (const t of data.transactions) {
    if (t.category) counts.set(t.category, (counts.get(t.category) ?? 0) + 1)
  }
  const frequent = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([category]) => category)
  return [...new Set([...data.settings.categories, ...frequent])]
}

export type Lookup = ReturnType<typeof lookup>
export function lookup(data: Data) {
  return {
    items: new Map(data.items.map((item) => [item.id, item.name])),
    characters: new Map(data.characters.map((c) => [c.id, c.name + ' · ' + c.world])),
    accounts: new Map(data.accounts.map((a) => [a.id, a.name])),
    transactions: new Map(data.transactions.map((t) => [t.id, t])),
    linked: new Set(data.sessions.map((s) => s.transactionId)),
  }
}

export function filterRows(
  data: Data,
  names: Lookup,
  filters: {
    search: string
    character: string
    account: string
    type: string
    from: string
    to: string
    sort: string
    currency: string
  },
) {
  const { search, character, account, type, from, to, sort, currency } = filters
  const needle = search.trim().toLowerCase()
  const recipients = new Set(data.characters.filter((c) => c.accountId === account).map((c) => c.id))
  const rows = data.transactions.filter((t) => {
    if (account && account !== t.accountId && !(t.toCharacterId && recipients.has(t.toCharacterId)))
      return false
    if (character && character !== t.characterId && character !== t.toCharacterId) return false
    if (type && type !== t.type) return false
    if (currency && currency !== t.currency) return false
    if (from || to) {
      const day = format(parseISO(t.occurredAt), 'yyyy-MM-dd')
      if ((from && day < from) || (to && day > to)) return false
    }
    if (!needle) return true
    return [
      t.category,
      t.description,
      t.id,
      t.amount,
      names.characters.get(t.characterId),
      t.itemId && names.items.get(t.itemId),
      t.toCharacterId && names.characters.get(t.toCharacterId),
      txLabels[t.type],
      names.accounts.get(t.accountId),
    ]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })
  rows.sort((a, b) => {
    if (sort === 'large' || sort === 'small') {
      if (a.currency !== b.currency) return a.currency.localeCompare(b.currency)
      if (a.amount !== b.amount)
        return (BigInt(a.amount) > BigInt(b.amount) ? 1 : -1) * (sort === 'large' ? -1 : 1)
    }
    return (
      (a.occurredAt.localeCompare(b.occurredAt) || a.createdAt.localeCompare(b.createdAt)) *
      (sort === 'old' ? 1 : -1)
    )
  })
  return rows
}
