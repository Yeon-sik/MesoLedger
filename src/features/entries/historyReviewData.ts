import type { Data, Transaction } from '../../domain/model'
import { formatAmount } from '../../domain/money'
import type { EnhanceEvent } from '../../providers/enhanceHistory'
import { kstTime } from '../../providers/privateHistory'
import { gearName, historyCandidateLookup } from './historyCosts'
import { heldDuring, type HistoryTarget } from './historyPeriod'

type Choice = { id: string; label: string }
export type ReviewRow = {
  event: EnhanceEvent
  duplicate: boolean
  choices: Choice[]
  itemId: string
  checkManual: boolean
  manual?: Transaction[]
  enabled: boolean
  price: string
}

const dateKey = (itemId: string, at: string) => itemId + ':' + kstTime(at).slice(0, 10)

export function prepareHistory(data: Data, owner: string, events: EnhanceEvent[], target?: HistoryTarget) {
  const findCandidates = historyCandidateLookup(data, owner)
  const choicesByPeriod = new Map<ReturnType<typeof findCandidates>, Choice[]>()
  const imported = new Set<string>()
  const manual = new Map<string, Transaction[]>()
  const acquired = new Map<string, string>()
  for (const tx of data.transactions) {
    if (tx.enhanceFingerprint) imported.add(tx.enhanceFingerprint)
    else if (tx.type === 'enhance' && tx.characterId === owner && tx.itemId) {
      const key = dateKey(tx.itemId, tx.occurredAt)
      const entries = manual.get(key) ?? []
      entries.push(tx)
      manual.set(key, entries)
    }
    if (tx.type === 'purchase' && tx.itemId)
      acquired.set(
        tx.itemId,
        kstTime(tx.occurredAt) + ' 취득 · ' + formatAmount(tx.amount, 'compact') + ' 메소',
      )
  }
  const counts = { otherItem: 0, beforePurchase: 0, outsidePeriod: 0, duplicates: 0, unmatched: 0 }
  const rows: ReviewRow[] = []
  const item = target?.asset.item
  for (const event of events) {
    if (target && item) {
      if (gearName(event.target) !== gearName(item.name)) {
        counts.otherItem++
        continue
      }
      if (event.occurredAt < target.asset.purchase.occurredAt) {
        counts.beforePurchase++
        continue
      }
      if (owner !== target.period.characterId || !heldDuring(target.period, event.occurredAt)) {
        counts.outsidePeriod++
        continue
      }
    }
    const duplicate = imported.has(event.fingerprint)
    const candidates = duplicate ? [] : findCandidates(event)
    const matched = item ? candidates.some((c) => c.id === item.id) : candidates.length > 0
    if (duplicate) counts.duplicates++
    else if (!matched) counts.unmatched++
    if (item && !matched) continue

    let choices = choicesByPeriod.get(candidates)
    if (!choices) {
      choices = candidates.map(({ id, slot }) => ({
        id,
        label: slot + ' · ' + acquired.get(id) + (target ? '' : ' · ' + id.slice(0, 6)),
      }))
      if (candidates.length) choicesByPeriod.set(candidates, choices)
    }
    const itemId = item?.id ?? (candidates.length === 1 ? candidates[0].id : '')
    const manualRows = manual.size && itemId ? manual.get(dateKey(itemId, event.occurredAt)) : undefined
    rows.push({
      event,
      duplicate,
      choices,
      itemId,
      checkManual:
        !!manualRows ||
        (!itemId && !!manual.size && candidates.some((c) => manual.has(dateKey(c.id, event.occurredAt)))),
      manual: manualRows,
      enabled: false,
      price: '',
    })
  }
  return { rows, counts }
}

export function canSelectTogether(row: ReviewRow) {
  return row.choices.length === 1 && !row.checkManual
}
