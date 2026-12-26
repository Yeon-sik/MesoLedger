import { addDays, parseISO } from 'date-fns'
import type { Currency, Data, Transaction, TxType } from './model'

export type LedgerFilter = {
  accountId?: string
  world?: string
  characterId?: string
  from?: string
  to?: string
  type?: TxType
}

export interface LedgerEntry {
  transactionId: string
  characterId: string
  currency: Currency
  delta: bigint
  income: bigint
  expense: bigint
  investment: bigint
  costDelta: bigint
  realized: bigint
  occurredAt: string
  type: TxType
}

export interface ItemState {
  id: string
  characterId: string
  status: 'held' | 'sold' | 'discarded'
  cost: bigint
  value: bigint | null
  realized: bigint | null
  unrealized: bigint | null
}

export interface Ledger {
  balance: bigint
  inflow: bigint
  outflow: bigint
  income: bigint
  expenses: bigint
  realized: bigint
  investment: bigint
  heldCost: bigint
  valuation: bigint | null
  unrealized: bigint | null
  unvalued: number
  cash: bigint
  pcbang: bigint
  mp: bigint
  items: ItemState[]
  entries: LedgerEntry[]
}

function entry(tx: Transaction, delta: bigint): LedgerEntry {
  return {
    transactionId: tx.id,
    characterId: tx.characterId,
    currency: tx.currency,
    delta,
    income: 0n,
    expense: 0n,
    investment: 0n,
    costDelta: 0n,
    realized: 0n,
    occurredAt: tx.occurredAt,
    type: tx.type,
  }
}

// Replay the full chain before applying any character filter. Historical cost
// follows the item even when the buyer is outside the selected account.
function post(tx: Transaction, states: Map<string, ItemState>): LedgerEntry[] {
  const amount = BigInt(tx.amount)
  const outgoing = entry(tx, -amount)
  const incoming = entry(tx, amount)
  switch (tx.type) {
    case 'hunt':
    case 'boss':
    case 'other':
      return [{ ...incoming, income: amount }]
    case 'expense':
      return [{ ...outgoing, expense: amount }]
    case 'pcbang':
    case 'cash':
      return [outgoing]
    case 'charge':
    case 'exchange':
      return [outgoing, { ...incoming, currency: tx.toCurrency!, delta: BigInt(tx.toAmount!) }]
    case 'transfer':
    case 'accountTransfer':
      return [outgoing, { ...incoming, characterId: tx.toCharacterId! }]
    case 'opening':
    case 'adjustment':
      return [tx.decrease ? outgoing : incoming]
    case 'purchase': {
      const id = tx.itemId!
      if (states.has(id)) throw new Error('같은 장비를 두 번 취득할 수 없습니다.')
      states.set(id, {
        id,
        characterId: tx.characterId,
        status: 'held',
        cost: amount,
        value: null,
        realized: null,
        unrealized: null,
      })
      return [{ ...outgoing, investment: amount, costDelta: amount }]
    }
    case 'enhance':
    case 'sale':
    case 'discard':
    case 'itemTransfer': {
      const item = states.get(tx.itemId!)
      if (!item) throw new Error('장비 취득 기록이 없거나 거래 일시가 취득보다 빠릅니다.')
      if (item.status !== 'held') throw new Error('이미 매각하거나 폐기한 장비에 후속 거래가 있습니다.')
      if (item.characterId !== tx.characterId)
        throw new Error('거래 시점에 장비를 보유한 캐릭터를 선택하세요. 이전 이력을 확인해 주세요.')
      if (tx.type === 'enhance') {
        // Only meso raises the meso cost basis. Each other wallet pays the actual charge once.
        if (tx.currency !== 'MESO') return [outgoing]
        item.cost += amount
        return [{ ...outgoing, investment: amount, costDelta: amount }]
      }
      if (tx.type === 'itemTransfer') {
        item.characterId = tx.toCharacterId!
        return [
          { ...outgoing, costDelta: -item.cost },
          { ...incoming, characterId: item.characterId, costDelta: item.cost },
        ]
      }
      const proceeds = amount - BigInt(tx.fee ?? '0')
      item.status = tx.type === 'sale' ? 'sold' : 'discarded'
      item.realized = proceeds - item.cost
      return [{ ...incoming, delta: proceeds, realized: item.realized, costDelta: -item.cost }]
    }
  }
}

function accumulate(ledger: Ledger, e: LedgerEntry, inPeriod: boolean, internal: boolean) {
  if (e.currency === 'MESO') ledger.balance += e.delta
  if (e.currency === 'MP') ledger.mp += e.delta
  if (!inPeriod) return
  ledger.entries.push(e)
  if (e.currency === 'KRW') {
    ledger.cash -= e.delta
    if (e.type === 'pcbang') ledger.pcbang -= e.delta
  }
  if (e.currency !== 'MESO') return
  if (!internal) {
    if (e.delta > 0n) ledger.inflow += e.delta
    else ledger.outflow -= e.delta
  }
  ledger.income += e.income
  ledger.expenses += e.expense
  ledger.realized += e.realized
  ledger.investment += e.investment
}

function summarizeItems(ledger: Ledger, states: Map<string, ItemState>, selected: Set<string>) {
  let valuation = 0n
  let unrealized = 0n
  let valued = 0
  for (const item of states.values()) {
    if (!selected.has(item.characterId)) continue
    ledger.items.push(item)
    if (item.status !== 'held') continue
    ledger.heldCost += item.cost
    if (item.value === null) {
      ledger.unvalued++
      continue
    }
    valued++
    item.unrealized = item.value - item.cost
    valuation += item.value
    unrealized += item.unrealized
  }
  const unknown = !valued && ledger.unvalued > 0
  ledger.valuation = unknown ? null : valuation
  ledger.unrealized = unknown ? null : unrealized
}

/** Flows use the selected period and type. Stocks always use the closing date. */
export function calculate(data: Data, filter: LedgerFilter = {}): Ledger {
  const start = filter.from ? +parseISO(filter.from) : -Infinity
  const end = filter.to ? +addDays(parseISO(filter.to), 1) : Infinity
  const selected = new Set(
    data.characters
      .filter(
        (c) =>
          (!filter.accountId || c.accountId === filter.accountId) &&
          (!filter.world || c.world === filter.world) &&
          (!filter.characterId || c.id === filter.characterId),
      )
      .map((c) => c.id),
  )
  const ledger: Ledger = {
    balance: 0n,
    inflow: 0n,
    outflow: 0n,
    income: 0n,
    expenses: 0n,
    realized: 0n,
    investment: 0n,
    heldCost: 0n,
    valuation: null,
    unrealized: null,
    unvalued: 0,
    cash: 0n,
    pcbang: 0n,
    mp: 0n,
    items: [],
    entries: [],
  }
  const states = new Map<string, ItemState>()
  const ordered = data.transactions
    .map((tx) => ({ tx, when: Date.parse(tx.occurredAt) }))
    .filter((t) => t.when < end)
    .sort((a, b) => a.when - b.when || Date.parse(a.tx.createdAt) - Date.parse(b.tx.createdAt))
  for (const { tx, when } of ordered) {
    const inPeriod = when >= start && (!filter.type || tx.type === filter.type)
    const internal = !!tx.toCharacterId && selected.has(tx.characterId) && selected.has(tx.toCharacterId)
    for (const e of post(tx, states)) {
      if (selected.has(e.characterId)) accumulate(ledger, e, inPeriod, internal)
    }
  }
  const latest = new Map<string, number>()
  for (const valuation of data.valuations) {
    const item = states.get(valuation.itemId)
    const at = Date.parse(valuation.valuedAt)
    if (!item || at >= end || at < (latest.get(item.id) ?? -Infinity)) continue
    latest.set(item.id, at)
    item.value = BigInt(valuation.amount)
  }
  summarizeItems(ledger, states, selected)
  return ledger
}
