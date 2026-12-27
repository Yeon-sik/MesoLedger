import { api, connectForLookup, mockNexon, personalKey } from './nexon-mock'
import { expect, test, type Page } from '@playwright/test'
import { exportBackup } from '../../src/database/backup'
import { sampleData } from '../../src/domain/demo'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const event = {
  character_name: '별빛나래',
  target_item: '새벽의 지팡이',
  date_create: new Date(Date.now() - 86400000).toISOString(),
}
const star = {
  ...event,
  id: 'private-star-id',
  world_name: '스카니아',
  before_starforce_count: 17,
  after_starforce_count: 18,
  item_upgrade_result: '성공',
}
function file(data: unknown, name = 'history.json') {
  return { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) }
}
async function open(page: Page) {
  const data = sampleData()
  data.profile.demo = false
  await page.goto('app/settings/')
  await page.getByLabel('JSON 복원').setInputFiles({
    name: 'book.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportBackup(data)),
  })
  await button(page, '교체하여 복원').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('app/items/')
  await page.getByLabel('기준 캐릭터', { exact: true }).selectOption(data.characters[0].id)
  await button(page, '강화 내역 가져오기').click()
  return page.getByRole('dialog')
}

test('개인 키로 강화 종류를 직접 조회하고 파일로 다시 가져와도 같은 기록을 두 번 저장하지 않는다', async ({
  page,
}) => {
  const requests = await mockNexon(page, (path, url) => {
    expect(path).toMatch(/^history\//)
    expect([...url.searchParams.keys()].sort()).toEqual(['count', 'date'])
    expect(url.searchParams.get('count')).toBe('1000')
    return { [path.slice(8).replace('-', '_') + '_history']: path === 'history/starforce' ? [star] : [] }
  })
  const modal = await open(page)
  const load = button(page, '강화 내역 불러오기')
  expect(requests).toHaveLength(0)
  await load.click()
  await connectForLookup(page)
  await expect(modal).toContainText('17성 → 18성')
  expect(requests).toEqual([
    'notice',
    'history/starforce',
    'history/potential',
    'history/cube',
    'history/soul-potential',
  ])
  await modal.getByLabel('사용 메소').fill('1억 5000만')
  await expect(modal.getByRole('status')).toContainText('150,000,000 메소')
  await button(page, '1건 장부에 등록').click()
  await expect(modal).toHaveCount(0)
  const expenses = page.getByRole('region', { name: '항목별 추가 비용' })
  await expect(expenses).toContainText('스타포스')
  await page.reload()
  await button(page, '강화 내역 가져오기').click()
  await button(page, 'JSON 파일').click()
  await modal.getByLabel('넥슨 강화 이력 JSON').setInputFiles(file({ starforce_history: [star] }))
  await load.click()
  await expect(modal).toContainText('이미 등록 1건')
  await expect(button(page, '0건 장부에 등록')).toBeDisabled()
  expect(requests).toHaveLength(5)
})

test('강화 조회 조건을 유지하고 확인을 마친 새 계정의 키로만 다시 조회한다', async ({ page }) => {
  await page.setViewportSize({ width: 350, height: 780 })
  const next = 'live_' + 'second-account'.repeat(4)
  const used: string[] = []
  await page.route(api + '**', (route) => {
    const key = route.request().headers()['x-nxopen-api-key']
    if (route.request().url() === api + 'notice')
      return key === personalKey || key === next
        ? route.fulfill({ json: { notice: [] } })
        : route.fulfill({ status: 403, json: {} })
    used.push(key)
    return route.fulfill({ json: { starforce_history: key === next ? [star] : [] } })
  })
  const modal = await open(page)
  for (const name of ['잠재능력', '큐브·특수 재화', '소울 잠재능력'])
    await modal.getByLabel(name, { exact: true }).uncheck()
  await button(page, '강화 내역 불러오기').click()
  await connectForLookup(page)
  await expect(modal.getByRole('alert')).toContainText('조회한 강화 기록이 없습니다')
  await button(page, '다른 키 연결').click()
  const manage = page.getByRole('dialog', { name: '넥슨 API 연결 관리' })
  await manage.getByLabel('새 개인 API 키').fill('live_' + 'rejected'.repeat(4))
  await button(page, '키 변경').click()
  await expect(manage.getByRole('alert')).toContainText('권한')
  await manage.getByRole('button', { name: '취소', exact: true }).click()
  await button(page, '강화 내역 불러오기').click()
  await expect(modal.getByRole('alert')).toContainText('조회한 강화 기록이 없습니다')
  await button(page, '다른 키 연결').click()
  await manage.getByLabel('새 개인 API 키').fill(next)
  await button(page, '키 변경').click()
  await expect(manage).toHaveCount(0)
  await expect(modal.getByRole('checkbox', { checked: true })).toHaveCount(1)
  await button(page, '강화 내역 불러오기').click()
  await expect(modal).toContainText('17성 → 18성')
  expect(used).toEqual([personalKey, personalKey, next])
})

test('모바일에서 재화 기록과 확인한 단가를 구분하여 등록하고 다른 캐릭터와 미보유 장비를 제외한다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 350, height: 780 })
  let apiCalls = 0
  await page.route(api + '**', (route) => {
    apiCalls++
    return route.abort()
  })
  const modal = await open(page)
  await button(page, 'JSON 파일').click()
  const cube = { ...event, id: 'cube-id', cube_type: '블랙 큐브' }
  await modal.getByLabel('넥슨 강화 이력 JSON').setInputFiles([
    file({
      cube_history: [cube, { ...cube, id: 'else', character_name: '다른캐릭터' }],
      next_cursor: 'cursor',
    }),
    file(
      {
        cube_history: [cube, { ...cube, id: 'unknown', target_item: '미등록 지팡이' }],
        potential_history: [
          {
            ...event,
            id: 'potential',
            potential_type: '잠재능력',
            potential_option_grade: '레전드리',
            item_level: 200,
            amount: 1,
          },
        ],
      },
      'next.json',
    ),
  ])
  await button(page, '강화 내역 불러오기').click()
  await expect(modal).toContainText('중복 응답 1건')
  await expect(modal).toContainText('다른 캐릭터 1건')
  await expect(modal).toContainText('장비 미연결 1건')
  await expect(modal).toContainText('다음 페이지')
  await expect(modal.getByRole('region', { name: /잠재능력 재설정/ }).getByLabel('사용 메소')).toHaveValue(
    '45000000',
  )
  await expect(modal.getByRole('status')).toContainText('선택 0건')
  await button(page, '자동 연결된 기록 선택').click()
  await button(page, '금액 비우기').click()
  await expect(modal.getByRole('status')).toContainText('사용 기록만 2건 · 0 메소')
  await button(page, '예상액 복원').click()
  await expect(modal.getByRole('status')).toContainText('사용 기록만 1건 · 45,000,000 메소')
  const save = button(page, '2건 장부에 등록')
  await expect(save).toBeDisabled()
  await modal.getByLabel(/월드 정보가 없는 기록/).check()
  await expect(save).toBeDisabled()
  await modal.getByLabel(/자동 계산한 1건의 예상 비용/).check()
  expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await save.click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByRole('group', { name: '금액 미입력 사용 기록' })).toContainText('블랙 큐브 · 1건')
  await expect(page.getByRole('article')).toContainText('잠재능력 재설정')
  expect(apiCalls).toBe(0)
})

test('페이지를 넘겨도 선택한 예상액만 비우거나 복원하고 수정한 금액은 보존한다', async ({ page }) => {
  const modal = await open(page)
  await button(page, 'JSON 파일').click()
  const potential_history = Array.from({ length: 31 }, (_, index) => ({
    ...event,
    id: String(index),
    potential_type: '잠재능력',
    potential_option_grade: '에픽',
    item_level: 200,
  }))
  await modal.getByLabel('넥슨 강화 이력 JSON').setInputFiles(file({ potential_history }))
  await button(page, '강화 내역 불러오기').click()
  await button(page, '자동 연결된 기록 선택').click()
  await modal.getByLabel('사용 메소').first().fill('100만')
  await modal.getByRole('checkbox').nth(1).uncheck()
  await button(page, '선택한 예상액 29건 비우기').click()
  await expect(modal.getByRole('status')).toContainText('사용 기록만 29건 · 1,000,000 메소')
  await button(page, '선택한 빈칸 29건 예상액 복원').click()
  await expect(modal.getByLabel('사용 메소').first()).toHaveValue('100만')
  await expect(modal.getByLabel('사용 메소').nth(1)).toHaveValue('18000000')
  await expect(modal.getByRole('checkbox').nth(1)).not.toBeChecked()
  await expect(modal.getByRole('status')).toContainText('선택 30건 · 사용 기록만 0건 · 523,000,000 메소')
  await button(page, '다음 페이지').click()
  await expect(modal.getByLabel('사용 메소')).toHaveValue('18000000')
  await modal.getByLabel(/월드 정보가 없는 기록/).check()
  await modal.getByLabel(/자동 계산한 29건의 예상 비용/).check()
  await button(page, '30건 장부에 등록').click()
  await expect(modal).toHaveCount(0)
  const card = page.getByRole('article')
  await card.getByRole('button', { name: /전체 이력/ }).click()
  await expect(card.locator('.entry-timeline li')).toHaveCount(30)
  await card.getByRole('button', { name: '다음 페이지' }).click()
  await expect(card.locator('.entry-timeline')).toContainText('잠재능력 재설정')
})
