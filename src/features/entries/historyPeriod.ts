import type { Transaction } from '../../domain/model'
import { firstHistoryDate, kstTime } from '../../providers/privateHistory'
import type { Asset } from './portfolio'

export type HoldingPeriod = {
  characterId: string
  start: string
  end?: string
  endedBy?: 'itemTransfer' | 'sale' | 'discard'
}

export type HistoryTarget = { asset: Asset; period: HoldingPeriod }

// Follow the ledger's order for backdated and same-time transactions. A transfer ends
// one interval and starts the next at the same instant, even on a return to an old owner.
export function holdingPeriods(asset: Asset): HoldingPeriod[] {
  const changes = asset.history
    .filter((entry): entry is Transaction => 'type' in entry && entry.type !== 'enhance')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.createdAt.localeCompare(b.createdAt))
  const periods: HoldingPeriod[] = []
  for (const tx of changes) {
    if (tx.type === 'purchase') {
      periods.push({ characterId: tx.characterId, start: tx.occurredAt })
    } else if (tx.type === 'itemTransfer' || tx.type === 'sale' || tx.type === 'discard') {
      const previous = periods.at(-1)!
      previous.end = tx.occurredAt
      previous.endedBy = tx.type
      if (tx.type === 'itemTransfer') periods.push({ characterId: tx.toCharacterId!, start: tx.occurredAt })
    }
  }
  return periods.filter((p) => !p.end || p.end > p.start).reverse()
}

export function heldDuring(period: HoldingPeriod, when: string) {
  return when >= period.start && (!period.end || when < period.end)
}

// The API accepts KST dates. Check exact ownership again after loading individual events.
export function historyRange(period?: HoldingPeriod) {
  const now = Date.now()
  const first = firstHistoryDate()
  const start = kstTime(period?.start ?? now - 6 * 86400000).slice(0, 10)
  const last = period?.end ? Math.min(Date.parse(period.end) - 1, now) : now
  const date = kstTime(last).slice(0, 10)
  return { from: start < first ? first : start, date, clipped: start < first }
}
