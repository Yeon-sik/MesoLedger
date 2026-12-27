import {
  estimateEnhancement,
  parseEquipmentLevel,
  type Estimate,
  type StarDiscounts,
} from '../../domain/enhancementEstimate'
import type { Data, Transaction } from '../../domain/model'
import { formatAmount, parseAmount } from '../../domain/money'
import type { EnhanceEvent } from '../../providers/enhanceHistory'
import { kstTime } from '../../providers/privateHistory'
import { gearName, historyCandidateLookup } from './historyCosts'
import { heldDuring, type HistoryTarget } from './historyPeriod'

export function cost(input: string) {
  if (!input.trim()) return '0'
  try {
    const amount = parseAmount(input)
    return amount === '0' ? null : amount
  } catch {
    return null
  }
}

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
  edited?: boolean
  estimate?: Estimate
}

export type LevelHint = { label: string; value: string; source: string }
export type ReviewSettings = {
  levels: Map<string, LevelHint>
  discounts: StarDiscounts
  canDiscount: boolean
}

function reviewSettings(
  data: Data,
  rows: ReviewRow[],
  liveLevel?: (id: string) => number | undefined,
): ReviewSettings {
  const observed = new Map<string, Set<number>>()
  const needsLevel = new Set<Choice[]>()
  let canDiscount = false
  for (const { choices, itemId, event } of rows) {
    if (!choices.length) continue
    if (event.itemLevel && itemId && choices.length === 1 && event.itemLevel <= 300) {
      const levels = observed.get(itemId) ?? new Set<number>()
      levels.add(event.itemLevel)
      observed.set(itemId, levels)
    }
    const pricing = event.pricing
    if (pricing.kind === 'manual' || pricing.kind === 'soul') continue
    if (pricing.kind === 'starforce' && pricing.stars < 17) canDiscount = true
    if (!event.itemLevel) needsLevel.add(choices)
  }

  const items = new Map(data.items.map((item) => [item.id, item]))
  const names = new Map<string, number>()
  for (const item of data.items) {
    const name = gearName(item.name)
    names.set(name, (names.get(name) ?? 0) + 1)
  }
  const levels = new Map<string, LevelHint>()
  for (const choices of needsLevel) {
    for (const { id, label } of choices) {
      if (levels.has(id)) continue
      const item = items.get(id)!
      const seen = observed.get(id)
      const inferred = seen?.size === 1 ? [...seen][0] : undefined
      const level = item.equipmentLevel ?? inferred ?? (seen?.size ? undefined : liveLevel?.(id))
      levels.set(id, {
        label: item.name + (names.get(gearName(item.name))! > 1 ? ' · ' + label : ''),
        value: level ? String(level) : '',
        source: item.equipmentLevel
          ? '구매 기록'
          : inferred
            ? '강화 이력'
            : level
              ? '착용 장비'
              : '직접 입력',
      })
    }
  }
  return { levels, discounts: { mvp: 0, pcRoom: false }, canDiscount }
}

// An empty manual correction is intentional (record usage only), so it must survive
// level and benefit changes, selection, paging and subsequent re-pricing.
export function priceRow(row: ReviewRow, settings: ReviewSettings): ReviewRow {
  if (!row.itemId) return { ...row, estimate: undefined, price: row.edited ? row.price : '' }
  const level = settings.levels.get(row.itemId)?.value
  const estimate = estimateEnhancement(row.event, parseEquipmentLevel(level), settings.discounts)
  return { ...row, estimate, price: row.edited ? row.price : (estimate.amount ?? '') }
}

export function historyEntry(row: ReviewRow) {
  const { event, estimate, price, edited, itemId } = row
  const description =
    estimate?.amount && !edited
      ? event.description +
        ' · 등록 시 예상 ' +
        formatAmount(estimate.amount) +
        ' 메소 (' +
        estimate.basis +
        ')'
      : event.description
  return { event: { ...event, description }, itemId, amount: price.trim() || '0' }
}

const dateKey = (itemId: string, at: string) => itemId + ':' + kstTime(at).slice(0, 10)

export function prepareHistory(
  data: Data,
  owner: string,
  events: EnhanceEvent[],
  target?: HistoryTarget,
  liveLevel?: (id: string) => number | undefined,
) {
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
  const settings = reviewSettings(data, rows, liveLevel)
  return { rows: rows.map((row) => priceRow(row, settings)), counts, settings }
}

export function canSelectTogether(row: ReviewRow) {
  return row.choices.length === 1 && !row.checkManual
}
