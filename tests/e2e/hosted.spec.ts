import { expect, test, type Page } from '@playwright/test'

const endpoint = process.env.PUBLIC_NEXON_RELAY_URL ?? ''
const key = process.env.PUBLIC_TURNSTILE_SITE_KEY
const widget = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const profile = { name: '봄단풍', world: '루나', job: '비숍', level: 275 }

test.skip(!endpoint || !key, '공개 조회와 Turnstile을 설정한 빌드에서 검증합니다.')

async function start(page: Page) {
  await page.goto('app/characters/')
  await page.getByRole('button', { name: '캐릭터 추가', exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('계정 이름').fill('개인 장부')
  await modal.getByLabel('닉네임').fill(profile.name)
  return modal
}

test('조회 시에만 보안 확인을 실행하고 같은 조회 결과를 재사용한다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  const calls: unknown[] = []
  let scripts = 0
  await page.route(widget, (route) => {
    scripts++
    return route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile = {
        render(container, options) {
          const button = document.createElement('button')
          button.textContent = options.action + ' ' + options.sitekey
          button.onclick = () => options.callback('proof')
          container.append(button)
          return 'mock'
        },
        remove() {}
      }`,
    })
  })
  await page.route(endpoint, (route) => {
    const request = route.request()
    const body = request.postDataJSON()
    calls.push(body)
    expect(request.headers().referer).toBeUndefined()
    expect(request.headers()['content-type']).toMatch(/^text\/plain/i)
    expect(request.headers()['x-turnstile-token']).toBeUndefined()
    if (body.equipmentWindow)
      return route.fulfill({ json: { profile, frames: [{ day: '', items: [] }], cash: [], android: null } })
    if (body.turnstileToken === 'proof') return route.fulfill({ json: { profile } })
    return route.fulfill({ status: 403, json: { code: 'TURNSTILE_REQUIRED' } })
  })
  const modal = await start(page)
  const search = modal.getByRole('button', { name: '넥슨 캐릭터 검색', exact: true })
  expect(scripts).toBe(0)
  expect(calls).toHaveLength(0)
  await search.click()
  const challenge = page.getByRole('dialog', { name: '보안 확인' })
  await expect(challenge).toBeVisible()
  await challenge.getByRole('button', { name: 'nexon_lookup ' + key }).click()
  await expect(challenge).toHaveCount(0)
  const apply = modal.getByRole('button', { name: '정보 적용' })
  await expect(apply).toBeVisible()
  await search.click()
  await apply.click()
  await modal.getByRole('button', { name: '캐릭터 저장' }).click()
  await expect(modal).toHaveCount(0)
  await page.goto('app/items/')
  const board = page.getByRole('region', { name: '메이플스토리 장비창' })
  const lookup = board.getByRole('button', { name: '장비 조회', exact: true })
  await expect(lookup).toBeVisible()
  const query = { name: profile.name, dates: [], profileOnly: true }
  const retry = { ...query, turnstileToken: 'proof' }
  expect(calls).toEqual([query, retry])
  await lookup.click()
  await expect(board).toContainText('장착 0개')
  await board.getByRole('button', { name: '장비 새로고침' }).click()
  await expect(board).toContainText('장착 0개')
  expect(calls).toEqual([query, retry, { name: profile.name, dates: [], equipmentWindow: true }])
  expect(scripts).toBe(1)
})

test('공개 조회 한도 초과와 서버 장애에도 캐릭터를 직접 저장한다', async ({ page }) => {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  let status = 429
  let calls = 0
  await page.route(endpoint, (route) => {
    calls++
    return route.fulfill({ status, body: 'unavailable' })
  })
  const modal = await start(page)
  const search = modal.getByRole('button', { name: '넥슨 캐릭터 검색', exact: true })
  await search.click()
  await expect(modal.getByRole('alert')).toContainText('조회 한도')
  status = 503
  await search.click()
  await expect(modal.getByRole('alert')).toContainText('조회 한도')
  expect(calls).toBe(1)
  await page.clock.setFixedTime(now + 60000)
  await search.click()
  await expect(modal.getByRole('alert')).toContainText('직접 입력')
  await search.click()
  await expect(modal.getByRole('alert')).toContainText('직접 입력')
  expect(calls).toBe(2)
  await modal.getByLabel('월드').fill(profile.world)
  await modal.getByLabel('직업').fill(profile.job)
  await modal.getByRole('button', { name: '캐릭터 저장' }).click()
  await expect(page.getByRole('article')).toContainText(profile.name)
})
