import { z } from 'zod'
import { nexonClient } from './nexon'
import { NexonError } from './nexonClient'
import type { EnhanceEvent } from './enhanceHistory'

export const historyKinds = {
  starforce: '스타포스',
  potential: '잠재능력',
  cube: '큐브·특수 재화',
  'soul-potential': '소울 잠재능력',
} as const

export function kstTime(date: string | number) {
  return new Date(new Date(date).getTime() + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
}

const day = z.iso.date()
const timestamp = z.iso.datetime({ offset: true })
const pageSize = 1000
const maxPages = 10

export function firstHistoryDate() {
  const today = kstTime(Date.now()).slice(0, 10)
  const start = new Date(today)
  start.setUTCFullYear(start.getUTCFullYear() - 2)
  return start.toISOString().slice(0, 10)
}

type Query = { from: string; date: string; types: EnhanceEvent['kind'][] }

// Process one page at a time. Never put an account's raw history or cursor in the lookup cache.
export async function* historyPages({ from, date, types }: Query, signal: AbortSignal) {
  if (
    !day.safeParse(from).success ||
    !day.safeParse(date).success ||
    from > date ||
    from < firstHistoryDate() ||
    date > kstTime(Date.now()).slice(0, 10)
  )
    throw new NexonError('한국 시간 기준 최근 2년 이내의 조회 기간을 선택하세요.')
  if (
    !types.length ||
    new Set(types).size !== types.length ||
    types.some((t) => !Object.hasOwn(historyKinds, t))
  )
    throw new NexonError('조회할 강화 종류를 확인하세요.')
  const client = nexonClient()
  const active = AbortSignal.any([signal, client.signal, AbortSignal.timeout(90000)])
  const invalid = () => new NexonError('넥슨 강화 내역의 응답 형식을 확인할 수 없습니다.')
  for (const type of types) {
    const field = type.replace('-', '_') + '_history'
    const cursors = new Set<string>()
    let cursor = ''
    for (let page = 0; ; page++) {
      if (page >= maxPages)
        throw new NexonError('강화 내역이 너무 많습니다. 조회 기간을 나누어 다시 시도하세요.')
      const params = { count: String(pageSize), ...(cursor ? { cursor } : { date }) }
      const value = await client.get(`history/${type}`, params, active)
      if (!value || typeof value !== 'object') throw invalid()
      const data = value as Record<string, unknown>
      const rows = data[field]
      if (!Array.isArray(rows) || rows.length > pageSize) throw invalid()
      let older = false
      const filtered = rows.filter((row) => {
        if (!timestamp.safeParse(row?.date_create).success || !Number.isFinite(Date.parse(row.date_create)))
          throw invalid()
        const created = kstTime(row.date_create).slice(0, 10)
        if (created < from) older = true
        return created >= from && created <= date
      })
      yield { [field]: filtered }
      active.throwIfAborted()
      // Grouped resets can return a short page even while another cursor is available.
      const next = data.next_cursor
      if (older || next == null || next === '') break
      if (typeof next !== 'string' || !next.trim() || next.length > 4096 || cursors.has(next))
        throw invalid()
      cursors.add(next)
      cursor = next
    }
  }
}

export async function historyFiles(files: File[]) {
  if (!files.length || files.length > 32 || files.reduce((n, f) => n + f.size, 0) > 16 * 1024 * 1024)
    throw Error('한 번에 JSON 파일 1~32개, 합계 16 MiB까지 선택하세요.')
  return Promise.all(files.map(async (file) => JSON.parse(await file.text()) as unknown))
}
