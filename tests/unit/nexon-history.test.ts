import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { connectNexon, disconnectNexon } from '../../src/providers/nexon'
import { historyPages, historyKinds } from '../../src/providers/privateHistory'
import { parseHistory } from '../../src/providers/enhanceHistory'

const character = { name: '단풍', world: '루나' }
const row = {
  id: 'private-id',
  character_name: character.name,
  target_item: '제네시스 스태프',
  date_create: '2026-02-01T00:00:00+09:00',
}
const query: Parameters<typeof historyPages>[0] = {
  from: '2026-02-01',
  date: '2026-02-01',
  types: ['starforce'],
}
const token = 'live_' + 'private'.repeat(10)
const request = vi.fn()
const read = (patch: Partial<typeof query> = {}, signal = new AbortController().signal) =>
  parseHistory(historyPages({ ...query, ...patch }, signal), character)
const starforce = (rows: unknown[], cursor?: string) =>
  Response.json({ count: rows.length, starforce_history: rows, next_cursor: cursor })

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-02-02T03:00:00Z'))
  request.mockReset().mockResolvedValueOnce(Response.json({ notice: [] }))
  vi.stubGlobal('fetch', request)
  await connectNexon(token, new AbortController().signal)
  request.mockClear()
})
afterEach(() => {
  disconnectNexon()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('네 종류를 해당 날짜로 조회하고 원본 ID·개인 옵션·커서를 버린다', async () => {
  const types = Object.keys(historyKinds) as typeof query.types
  request.mockImplementation(async (url: URL, options: RequestInit) => {
    const kind = url.pathname.split('/').at(-1)!
    expect(url.href).toBe(
      'https://open.api.nexon.com/maplestory/v1/history/' + kind + '?count=1000&date=2026-02-01',
    )
    expect(options.headers).toEqual({ 'x-nxopen-api-key': token })
    return Response.json({
      [kind.replace('-', '_') + '_history']: [
        {
          ...row,
          after_potential_option: [{ grade: '에픽', value: 'private-option' }],
          extra: 'private-other',
        },
      ],
    })
  })
  const result = await read({ types })
  expect(result.events.map((event) => event.kind)).toEqual(types)
  expect(request).toHaveBeenCalledTimes(4)
  expect(JSON.stringify(result)).not.toContain('private')
})

it('짧은 페이지도 커서를 따라가고 한국 날짜 양끝의 같은 캐릭터만 한 번씩 반영한다', async () => {
  const cursor = 'secret+/=&커서'
  request
    .mockResolvedValueOnce(
      starforce(
        [
          { ...row, id: 'late', date_create: '2026-02-01T15:00:00Z' },
          { ...row, id: 'end', date_create: '2026-02-01T14:59:59.999Z' },
          { ...row, character_name: '단풍2' },
          { ...row, world_name: '다른월드' },
          row,
        ],
        cursor,
      ),
    )
    .mockResolvedValueOnce(
      starforce(
        [
          row,
          { ...row, id: 'start', date_create: '2026-01-29T15:00:00Z' },
          { ...row, id: 'early', date_create: '2026-01-29T14:59:59.999Z' },
        ],
        'outside-range',
      ),
    )
  const result = await read({ from: '2026-01-30' })
  expect(result).toMatchObject({ excluded: 2, duplicates: 1, partial: false })
  expect(result.events.map((event) => event.occurredAt)).toEqual([
    '2026-02-01T14:59:59.999Z',
    '2026-01-31T15:00:00.000Z',
    '2026-01-29T15:00:00.000Z',
  ])
  expect(request.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
    { count: '1000', date: query.date },
    { count: '1000', cursor },
  ])
  expect(JSON.stringify(result)).not.toMatch(/private|secret/)
})

it('미래·범위 밖·중복 종류·이미 취소한 조회는 요청을 보내지 않는다', async () => {
  for (const patch of [
    { date: '2026-02-03' },
    { from: '2024-02-01' },
    { date: '2026-02-29' },
    { from: '2026-02-02' },
    { types: [] },
    { types: ['cube', 'cube'] },
    { types: ['../id'] },
  ])
    await expect(read(patch as Partial<typeof query>)).rejects.toThrow()
  await expect(read({}, AbortSignal.abort())).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})

it('같은 커서나 잘못된 날짜를 받으면 일부 이력을 저장하지 않는다', async () => {
  request.mockImplementation(async () => starforce([row], 'secret-cursor'))
  await expect(read()).rejects.toThrow('응답 형식')
  expect(request).toHaveBeenCalledTimes(2)
  request.mockResolvedValueOnce(starforce([{ ...row, date_create: '2026-02-30T00:00:00Z' }]))
  await expect(read()).rejects.toThrow('응답 형식')
})

it('승인 실패와 호출 한도 응답에 포함된 개인 정보를 표시하지 않는다', async () => {
  request.mockResolvedValueOnce(
    Response.json({ error: { name: 'OPENAPI00003', message: token } }, { status: 400 }),
  )
  await expect(read()).rejects.toThrow('허용 IP')
  request.mockResolvedValueOnce(Response.json({ message: token }, { status: 429 }))
  await expect(read()).rejects.toThrow('한도')
  await expect(read()).rejects.not.toThrow('private')
  expect(request).toHaveBeenCalledTimes(2)
})
