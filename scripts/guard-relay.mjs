// Operator-only. Read control-plane analytics without polling the public Worker.
export const relayModes = ['--status', '--guard', '--pause', '--resume']
const api = 'https://api.cloudflare.com/client/v4'
const query = `query($account: String!, $today: Time!, $recent: Time!) {
  viewer { accounts(filter: {accountTag: $account}) {
    daily: workersInvocationsAdaptive(limit: 1, filter: {datetime_geq: $today}) {
      sum { requests }
    }
    burst: workersInvocationsAdaptive(limit: 1, filter: {
      datetime_geq: $recent, scriptName: "mesoledger-nexon"
    }) { sum { requests } }
  } }
}`

function requests(rows) {
  if (Array.isArray(rows) && !rows.length) return 0
  const count = rows?.[0]?.sum?.requests
  if (!Number.isSafeInteger(count) || count < 0) throw Error('Cloudflare 집계를 확인할 수 없습니다.')
  return count
}

export async function checkRoute(mode, account, token, send = fetch) {
  if (!relayModes.includes(mode) || !token || !/^[a-f0-9]{32}$/.test(account))
    throw Error('Cloudflare 계정과 명령을 확인하세요.')
  const route = '/accounts/' + account + '/workers/scripts/mesoledger-nexon/subdomain'
  async function request(path, body) {
    const res = await send(api + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) throw Error('Cloudflare 관리 API 오류 ' + res.status)
    const data = await res.json()
    if (data.errors?.length || data.success === false) throw Error('Cloudflare 권한과 응답을 확인하세요.')
    return data
  }
  const state = (await request(route)).result
  if (typeof state?.enabled !== 'boolean' || state.previews_enabled !== false)
    throw Error('중계 공개 경로 또는 미리보기 설정을 확인하세요.')
  const result = { enabled: state.enabled }
  let enabled = mode === '--resume'
  if (mode === '--status' || mode === '--guard') {
    const now = Date.now()
    const variables = {
      account,
      today: new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z',
      recent: new Date(now - 300000).toISOString(),
    }
    const stats = (await request('/graphql', { query, variables })).data?.viewer?.accounts?.[0]
    result.accountToday = requests(stats?.daily)
    result.relayLast5min = requests(stats?.burst)
    // These are sampled estimates. Reserve room for the other Workers and reporting delay.
    result.alert = result.accountToday >= 80000 || result.relayLast5min >= 5000
    if (mode === '--status' || !result.alert) return result
    enabled = false
  }
  if (state.enabled !== enabled) {
    const updated = (await request(route, { enabled, previews_enabled: false })).result
    if (updated?.enabled !== enabled || updated.previews_enabled !== false)
      throw Error('중계 경로 변경 결과를 확인하세요.')
    result.enabled = enabled
  }
  return result
}
