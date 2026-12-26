import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek, subDays } from 'date-fns'
import type { Data, PlaySession, Transaction, TxType } from '../../domain/model'
import { calculate } from '../../domain/ledger'
import type { Point } from './Chart'
import { bounds, byHour, hourly, localDay, overlap, payback } from './math'
import { comparisonWeeks, weeklyIncome } from './weeks'

export type Scope = {
  accountId?: string
  world?: string
  characterId?: string
  from?: string
  to?: string
  type?: TxType
}
type Ledger = ReturnType<typeof calculate>
type Entry = Ledger['entries'][number]

export function charactersIn(data: Data, scope: Scope) {
  return data.characters.filter(
    (c) =>
      (!scope.accountId || c.accountId === scope.accountId) &&
      (!scope.world || c.world === scope.world) &&
      (!scope.characterId || c.id === scope.characterId),
  )
}

export function characterNames(data: Data) {
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  return new Map(
    data.characters.map((c) => [c.id, `${c.name} · ${c.world} (${accounts.get(c.accountId)})`]),
  )
}

function period(scope: Scope) {
  return bounds({ from: scope.from ?? '', to: scope.to ?? '' })
}

function add(map: Map<string, bigint[]>, key: string, ...values: bigint[]) {
  const old = map.get(key)
  if (old) values.forEach((v, i) => (old[i] += v))
  else map.set(key, values)
}

function points(map: Map<string, bigint[]>, byDate = true): Point[] {
  return [...map]
    .sort(([a], [b]) => (byDate ? a.localeCompare(b) : 0))
    .map(([name, values]) => ({ name, values }))
}

function timeSlices(sessions: PlaySession[], scope: Scope) {
  const range = period(scope)
  return sessions.flatMap((s) => {
    if (!s.end) return []
    const start = +parseISO(s.start)
    const end = +parseISO(s.end)
    const ms = overlap(start, end, range)
    return ms > 0
      ? [{ session: s, ms, start: Math.max(start, range.start), end: Math.min(end, range.end) }]
      : []
  })
}

export function net(entry: Entry) {
  return entry.currency === 'MESO' ? entry.income - entry.expense : 0n
}

function recent(entries: Entry[], end: Date, days: number) {
  const first = +subDays(end, days - 1)
  return entries.reduce((sum, e) => (Date.parse(e.occurredAt) >= first ? sum + net(e) : sum), 0n)
}

export function report(data: Data, scope: Scope) {
  const ledger = calculate(data, scope)
  const characters = charactersIn(data, scope)
  const included = new Set(characters.map((c) => c.id))
  const sessions = data.sessions.filter((s) => included.has(s.characterId))
  const slices = timeSlices(sessions, scope)
  const timeMs = slices.reduce((n, s) => n + s.ms, 0)
  const pcMs = slices.reduce((n, s) => n + (s.session.pcbang ? s.ms : 0), 0)
  const netIncome = ledger.income - ledger.expenses
  const today = scope.to ? parseISO(scope.to) : parseISO(localDay(new Date()))
  const tomorrow = +addDays(today, 1)
  const recentWindow = ledger.entries.filter((e) => Date.parse(e.occurredAt) < tomorrow)
  const activity7 = recent(recentWindow, today, 7)
  const activity30 = recent(recentWindow, today, 30)
  const hourlyIncome = hourly(netIncome, timeMs)
  const hourlyPc = hourly(ledger.pcbang, pcMs)
  const opportunity =
    data.settings.hourlyValue !== undefined
      ? (BigInt(data.settings.hourlyValue) * BigInt(timeMs)) / 3_600_000n
      : null
  const assetEstimate = ledger.valuation === null ? null : ledger.balance + ledger.valuation
  return {
    ledger,
    characters,
    sessions,
    slices,
    timeMs,
    pcMs,
    netIncome,
    activity7,
    activity30,
    hourlyIncome,
    hourlyPc,
    opportunity,
    assetEstimate,
  }
}

type Report = ReturnType<typeof report>

export function dashboardCharts(data: Data, scope: Scope, summary: Report) {
  const { ledger, characters } = summary
  const names = characterNames(data)
  const tx = new Map(data.transactions.map((t) => [t.id, t]))
  const monthly = new Map<string, bigint[]>()
  const byCharacter = new Map<string, bigint[]>()
  const categories = new Map<string, bigint[]>()
  let purchase = 0n
  let enhance = 0n
  for (const e of ledger.entries) {
    if (e.currency !== 'MESO') continue
    if (e.income || e.expense) {
      add(monthly, format(parseISO(e.occurredAt), 'yyyy-MM'), e.income, e.expense)
      add(byCharacter, e.characterId, e.income)
    }
    if (e.type === 'purchase') purchase += e.investment
    if (e.type === 'enhance') enhance += e.investment
    if (e.expense || e.investment) {
      const transaction = tx.get(e.transactionId)
      const label = e.type === 'purchase' ? '구매' : e.type === 'enhance' ? '강화' : '소비'
      add(categories, `${label} · ${transaction?.category || '미분류'}`, e.expense + e.investment)
    }
  }
  // Stock figures need the opening balance and the entire item history even for a filtered income report.
  const all =
    scope.type || scope.from
      ? calculate(data, { ...scope, type: undefined, from: undefined }).entries
      : ledger.entries
  const changes = new Map<string, bigint[]>()
  let stock = 0n
  const { start } = period(scope)
  for (const e of all) {
    if (e.currency !== 'MESO') continue
    stock += e.delta + e.costDelta
    if (Date.parse(e.occurredAt) >= start) changes.set(localDay(parseISO(e.occurredAt)), [stock])
  }
  if (!changes.size && stock !== 0n) changes.set(scope.to || localDay(new Date()), [stock])
  const today = localDay(new Date())
  const weeks = comparisonWeeks(scope.to || today, today)
  return {
    comparison: weeks && {
      current: { ...weeks.current, totals: weeklyIncome(all, weeks.current) },
      previous: { ...weeks.previous, totals: weeklyIncome(all, weeks.previous) },
    },
    monthly: points(monthly),
    byCharacter: characters
      .filter((c) => byCharacter.has(c.id))
      .map((c) => ({ name: names.get(c.id)!, values: byCharacter.get(c.id)! })),
    investment: [
      { name: '취득', values: [purchase] },
      { name: '강화', values: [enhance] },
    ],
    changes: points(changes),
    categories: points(categories, false),
  }
}

function groupResult() {
  return { income: 0n, expenses: 0n, investment: 0n, realized: 0n, ms: 0, cash: 0n }
}
export type Performance = ReturnType<typeof groupResult>

function accumulate(row: Performance, e: Entry) {
  if (e.currency === 'KRW') row.cash -= e.delta
  if (e.currency !== 'MESO') return
  row.income += e.income
  row.expenses += e.expense
  row.investment += e.investment
  row.realized += e.realized
}

export function profitability(data: Data, scope: Scope, summary: Report, weekStartsOn: 1 | 4 = 1) {
  const { characters, slices, ledger } = summary
  const tx = new Map<string, Transaction>(data.transactions.map((t) => [t.id, t]))
  const names = characterNames(data)
  const weekly = new Map<string, bigint[]>()
  const boss = new Map<string, Performance>()
  const chars = new Map(characters.map((c) => [c.id, groupResult()]))
  const owner = new Map(characters.map((c) => [c.id, c.accountId]))
  const accounts = new Map(characters.map((c) => [c.accountId, groupResult()]))
  function bossGroup(category: string) {
    const key = category.trim() || '미분류'
    if (!boss.has(key)) boss.set(key, groupResult())
    return boss.get(key)!
  }
  for (const e of ledger.entries) {
    accumulate(chars.get(e.characterId)!, e)
    accumulate(accounts.get(owner.get(e.characterId)!)!, e)
    if (e.type === 'boss') {
      const week = localDay(startOfWeek(parseISO(e.occurredAt), { weekStartsOn }))
      add(weekly, week, e.income)
      accumulate(bossGroup(tx.get(e.transactionId)?.category || ''), e)
    }
  }
  for (const { session, ms } of slices) {
    chars.get(session.characterId)!.ms += ms
    accounts.get(owner.get(session.characterId)!)!.ms += ms
    if (session.activity === '보스') bossGroup(session.category).ms += ms
  }
  // The denominator is the selected period including days with no activity.
  const end = scope.to ? parseISO(scope.to) : parseISO(localDay(new Date()))
  const defaultStart = subDays(end, 27)
  const start = scope.from ? parseISO(scope.from) : defaultStart
  const window = bounds({ from: localDay(start), to: localDay(end) })
  // One type alone cannot include both revenue and acquisition costs.
  const recoveryLedger = scope.type ? calculate(data, { ...scope, type: undefined }) : ledger
  const windowNet = recoveryLedger.entries.reduce((total, e) => {
    const time = Date.parse(e.occurredAt)
    return time >= window.start && time < window.end ? total + net(e) : total
  }, 0n)
  const days = BigInt(differenceInCalendarDays(end, start) + 1)
  const rate = days > 0n ? (windowNet * 7n) / days : 0n
  return {
    chars: characters.map((c) => ({ id: c.id, name: names.get(c.id)!, ...chars.get(c.id)! })),
    accounts: data.accounts
      .filter((a) => accounts.has(a.id))
      .map((a) => ({ id: a.id, name: a.name, ...accounts.get(a.id)! })),
    boss: [...boss].map(([name, v]) => ({ name, ...v, perHour: hourly(v.income, v.ms) })),
    weekly: points(weekly),
    rate,
    days,
    recoveryInvestment: recoveryLedger.investment,
    recovery: payback(recoveryLedger.investment * days, windowNet * 7n),
  }
}

export function timeCharts(data: Data, summary: Report) {
  const daily = new Map<string, bigint[]>()
  const hours = new Map<string, bigint[]>()
  const categories = new Map<string, bigint[]>()
  const names = characterNames(data)
  const characters = new Map<string, bigint[]>()
  const costs = new Map<string, bigint[]>()
  for (const { session, start, end, ms } of summary.slices) {
    add(characters, session.characterId, BigInt(ms))
    add(categories, session.activity, BigInt(ms))
    byHour(start, end, (day, hour, elapsed) => {
      add(daily, day, BigInt(elapsed), session.pcbang ? BigInt(elapsed) : 0n)
      add(hours, String(hour).padStart(2, '0') + '시', BigInt(elapsed))
    })
  }
  for (const e of summary.ledger.entries) {
    if (e.type === 'pcbang') add(costs, localDay(parseISO(e.occurredAt)), -e.delta)
  }
  return {
    daily: points(daily),
    hours: points(hours),
    categories: points(categories, false),
    costs: points(costs),
    characters: points(characters, false).map((row) => ({ ...row, name: names.get(row.name)! })),
  }
}
