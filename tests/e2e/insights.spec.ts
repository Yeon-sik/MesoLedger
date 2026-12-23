import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const metric = (page: Page, label: string) =>
  page
    .locator('.ml-stat')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('strong')

test('demo account charts, scoped totals and equipment earnings', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto('app/?demo=1')
  await expect(metric(page, '실현손익')).toHaveText('+6억')
  await expect(metric(page, '미실현 평가손익')).toHaveText('+20억')
  await expect(metric(page, '장비 취득·강화 원가')).toHaveText('156억')
  await expect(page.locator('.ml-plot svg.recharts-surface')).toHaveCount(5)
  await expect(
    page.locator('.ml-chart').filter({ hasText: '월별 활동 수익과 소비' }).locator('.recharts-line-curve'),
  ).toHaveCount(2)
  await expect(page.locator('.ml-warning')).toContainText('1개')
  await page.getByRole('combobox', { name: '월드', exact: true }).selectOption('루나')
  await expect(metric(page, '실현손익')).toHaveText('0')
  await expect(metric(page, '장비 평가액')).toHaveText('미평가')
  await button(page, '전체').click()
  await page.getByRole('combobox', { name: '거래 유형', exact: true }).selectOption('boss')
  await expect(metric(page, '실현손익')).toHaveText('0')
  await expect(metric(page, '장비 평가액')).toHaveText('140억')
  await page.goto('app/analytics/?demo=1')
  await expect(page.getByRole('heading', { name: '캐릭터별 손익' })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: '은하 망토' })).toContainText('+6억')
  await expect(page.getByRole('row').filter({ hasText: '주간 보스' })).toContainText('46시간')
  await button(page, '특정 투자로 늘어난 수익 따로 계산').click()
  await expect(page.getByRole('form', { name: '시나리오 A' })).toBeVisible()
  expect(errors).toEqual([])
})

test('manual overnight PC session, opportunity cost, editing and filtering', async ({ page }) => {
  await page.goto('app/time/?demo=1')
  await button(page, '수동 입력').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('시작 시각').fill('2023-01-10T23:30')
  await dialog.getByLabel('종료 시각').fill('2023-01-11T01:30')
  await dialog.getByLabel('PC방 이용').check()
  await dialog.getByLabel('PC방 결제 금액 (원, 선택)').fill('6000')
  await button(page, '시간 저장').click()
  await expect(dialog).toHaveCount(0)
  await page.getByLabel('시작일').fill('2023-01-10')
  await page.getByLabel('종료일').fill('2023-01-11')
  await expect(metric(page, 'PC방 이용')).toHaveText('2시간 0분')
  await expect(metric(page, 'PC방 시간당 실지출')).toHaveText('3,000원')
  await page.getByLabel('시간당 가치 (원)').fill('5000')
  await button(page, '가치 저장').click()
  await expect(page.getByText('1만원', { exact: true })).toBeVisible()
  await button(page, '수정').click()
  await dialog.getByLabel('PC방 결제 금액 (원, 선택)').fill('8000')
  await button(page, '시간 저장').click()
  await expect(metric(page, 'PC방 시간당 실지출')).toHaveText('4,000원')
  await page.getByLabel('시작일').fill('2023-01-11')
  await expect(metric(page, 'PC방 이용')).toHaveText('1시간 30분')
  await expect(metric(page, 'PC방 시간당 실지출')).toHaveText('0원')
})

test('running timer survives a closed tab and offers continue or stop', async ({ page, context }) => {
  await page.goto('app/time/?demo=1')
  await button(page, '타이머 시작').click()
  await expect(page.getByText('타이머 작동 중')).toBeVisible()
  await page.close()
  const next = await context.newPage()
  await next.goto('app/time/?demo=1')
  await expect(button(next, '타이머 시작')).toHaveCount(0)
  await button(next, '이어가기').click()
  await expect(next.locator('.ml-counter')).not.toHaveText('00:00:00')
  await button(next, '타이머 종료').click()
  await button(next, '종료하고 저장').click()
  await expect(next.getByRole('dialog')).toHaveCount(0)
  await next.reload()
  await expect(button(next, '타이머 시작')).toBeVisible()
  await expect(button(next, '수정')).toHaveCount(24)
})

test('independent A and B estimates persist without populating the actual ledger', async ({ page }) => {
  await page.goto('app/scenarios/?demo=1')
  for (const [side, weekly] of [
    ['A', '110'],
    ['B', '30'],
  ]) {
    const form = page.getByRole('form', { name: '시나리오 ' + side })
    const values: Record<string, string> = {
      이름: '투자 ' + side,
      '투자 예정 메소': '1000',
      '보유 메소': '1200',
      '추가 주간 순수익': weekly,
      '별도 주간 유지비': '30',
      '예상 순처분가': '320',
      '이용 기간 (주)': '10',
    }
    for (const [key, value] of Object.entries(values))
      await form.getByLabel(key, { exact: true }).fill(value)
    await button(page, side + ' 저장').click()
    await expect(button(page, side + ' 변경 저장')).toBeVisible()
  }
  await page.reload()
  const recovery = page.getByRole('row').filter({ hasText: '단순 회수기간' })
  await expect(recovery).toContainText('13주')
  await expect(recovery).toContainText('회수 불가')
  const result = page.getByRole('row').filter({ hasText: '종료 시 순효과 · 처분 포함' })
  await expect(result).toContainText('+120')
  await expect(result).toContainText('-680')
  await page.goto('app/?demo=1')
  await expect(metric(page, '장비 취득·강화 원가')).toHaveText('156억')
})
