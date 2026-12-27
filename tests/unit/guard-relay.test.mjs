import { expect, it } from 'vitest'
import { checkRoute } from '../../scripts/guard-relay.mjs'

const account = 'a'.repeat(32)
const api = 'https://api.cloudflare.com/client/v4'
const route = api + '/accounts/' + account + '/workers/scripts/mesoledger-nexon/subdomain'
function fixture(daily, burst, enabled = true) {
  const updates = []
  async function send(url, options) {
    expect(options.redirect).toBe('error')
    if (url === api + '/graphql') {
      const { variables, query } = JSON.parse(options.body)
      expect(query).toContain('scriptName: "mesoledger-nexon"')
      expect(variables.today).toMatch(/T00:00:00Z$/)
      expect(variables.account).toBe(account)
      const row = (requests) => [{ sum: { requests } }]
      const stats = { daily: row(daily), burst: row(burst) }
      return Response.json({ data: { viewer: { accounts: [stats] } } })
    }
    expect(url).toBe(route)
    if (options.method === 'POST') {
      const body = JSON.parse(options.body)
      updates.push(body)
      enabled = body.enabled
    }
    return Response.json({ success: true, result: { enabled, previews_enabled: false } })
  }
  return { run: (mode) => checkRoute(mode, account, 'mock', send), updates }
}

it.each([
  [80000, 0],
  [6000, 5000],
])('계정 하루 %i건, 중계 5분 %i건에서 중계 경로만 중지한다', async (day, recent) => {
  const { run, updates } = fixture(day, recent)
  expect(await run('--status')).toMatchObject({ enabled: true, alert: true })
  expect(updates).toEqual([])
  expect(await run('--guard')).toMatchObject({ enabled: false })
  await run('--guard')
  expect(updates).toEqual([{ enabled: false, previews_enabled: false }])
})

it('기준 미만이면 현 상태를 유지하고 수동 복구 시에도 미리보기 주소는 열지 않는다', async () => {
  const { run, updates } = fixture(79999, 4999)
  expect(await run('--guard')).toMatchObject({ enabled: true, alert: false })
  await run('--pause')
  expect(await run('--guard')).toMatchObject({ enabled: false, alert: false })
  await run('--resume')
  expect(updates).toEqual([
    { enabled: false, previews_enabled: false },
    { enabled: true, previews_enabled: false },
  ])
})

it('사용량을 확인할 수 없을 때 임의로 경로를 변경하지 않는다', async () => {
  const { run, updates } = fixture(null, 10000)
  await expect(run('--guard')).rejects.toThrow('집계')
  expect(updates).toEqual([])
})
