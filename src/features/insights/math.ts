import { addDays, format, parseISO } from 'date-fns'

export type Span = { from: string; to: string }

/** Local calendar bounds, including the whole final day even on a DST change. */
export function bounds({ from, to }: Span) {
  return {
    start: from ? +parseISO(from) : -Infinity,
    end: to ? +addDays(parseISO(to), 1) : Infinity,
  }
}

export function localDay(date: number | Date) {
  return format(date, 'yyyy-MM-dd')
}

export function localInput(date: number | Date) {
  return format(date, "yyyy-MM-dd'T'HH:mm:ss")
}

export function overlap(start: number, end: number, range: ReturnType<typeof bounds>) {
  return Math.max(0, Math.min(end, range.end) - Math.max(start, range.start))
}

/** Split at local clock boundaries, using real elapsed milliseconds. */
export function byHour(start: number, end: number, add: (day: string, hour: number, ms: number) => void) {
  for (let at = start; at < end;) {
    const current = new Date(at)
    const next = Math.min(
      end,
      at +
        3_600_000 -
        current.getMinutes() * 60_000 -
        current.getSeconds() * 1000 -
        current.getMilliseconds(),
    )
    add(localDay(current), current.getHours(), next - at)
    at = next
  }
}

export function clock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

export function duration(ms: number) {
  if (ms < 60_000) return Math.floor(ms / 1000) + '초'
  const minutes = Math.floor(ms / 60_000)
  return (
    (minutes >= 60 ? Math.floor(minutes / 60).toLocaleString('ko-KR') + '시간 ' : '') +
    (minutes % 60) +
    '분'
  )
}

export function hourly(amount: bigint, ms: number) {
  return ms > 0 ? (amount * 3_600_000n) / BigInt(ms) : null
}

/** Round up to the next whole week in which the cost is actually recovered. */
export function payback(cost: bigint, weekly: bigint) {
  if (cost === 0n) return 0n
  return weekly > 0n ? (cost + weekly - 1n) / weekly : null
}

export function weeksText(weeks: bigint | null) {
  return weeks === null ? '회수 불가' : weeks.toLocaleString('ko-KR') + '주'
}

export function simulate(input: {
  balance: bigint
  cost: bigint
  additional: bigint
  maintenance: bigint
  disposal: bigint
  weeks: number
}) {
  const { balance, cost, additional, maintenance, disposal, weeks } = input
  if (Object.values(input).some((value) => value < 0) || !Number.isSafeInteger(weeks) || weeks < 1) {
    throw new Error('금액은 0 이상, 기간은 1주 이상의 정수로 입력하세요.')
  }
  const weekly = additional - maintenance
  const earnings = weekly * BigInt(weeks)
  return {
    liquid: balance - cost,
    weekly,
    earnings,
    payback: payback(cost, weekly),
    withoutSale: earnings - cost,
    withSale: earnings - cost + disposal,
  }
}
