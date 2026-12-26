import { addDays, parseISO, startOfWeek } from 'date-fns'
import type { LedgerEntry } from '../../domain/ledger'
import { bounds, localDay, type Span } from './math'

export const bossWeekStart = 4

// Use the same device-local calendar as the date inputs and ledger reports.
export function bossWeek(anchor: string, offset = 0): Span | null {
  const start = addDays(startOfWeek(parseISO(anchor), { weekStartsOn: bossWeekStart }), offset * 7)
  const end = addDays(start, 6)
  if (start.getFullYear() < 1 || end.getFullYear() > 9999) return null
  return { from: localDay(start), to: localDay(end) }
}

export function comparisonWeeks(anchor: string, today: string) {
  const week = bossWeek(anchor)
  const previous = bossWeek(anchor, -1)
  if (!week || !previous || week.from > today) return null
  const to = anchor < today ? anchor : today
  return {
    current: { from: week.from, to },
    previous: { from: previous.from, to: localDay(addDays(parseISO(to), -7)) },
  }
}

export function weeklyIncome(
  entries: Pick<LedgerEntry, 'currency' | 'type' | 'occurredAt' | 'income'>[],
  span: Span,
) {
  const { start, end } = bounds(span)
  const totals = { boss: 0n, hunt: 0n, other: 0n }
  for (const tx of entries) {
    if (tx.currency !== 'MESO') continue
    if (tx.type !== 'boss' && tx.type !== 'hunt' && tx.type !== 'other') continue
    const time = Date.parse(tx.occurredAt)
    if (time >= start && time < end) totals[tx.type] += tx.income
  }
  return { ...totals, all: totals.boss + totals.hunt + totals.other }
}
