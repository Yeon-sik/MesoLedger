import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const nav = (page: Page, name: string) =>
  page.getByRole('navigation').getByText(name, { exact: true }).click()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function newBook(page: Page) {
  await page.goto('./')
  await page.getByRole('link', { name: '장부 시작하기' }).click()
  await button(page, '계정과 캐릭터 등록').click()
  await button(page, '계정 추가').click()
  await page.getByLabel('계정 이름').fill('나의 계정')
  await button(page, '계정 저장').click()
  await button(page, '캐릭터 추가').click()
  const dialog = page.getByRole('dialog')
  for (const [label, value] of [
    ['닉네임', '겨울단풍'],
    ['월드', '루나'],
    ['직업', '히어로'],
  ])
    await dialog.getByLabel(label, { exact: true }).fill(value)
  await button(page, '캐릭터 저장').click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('n')
  await dialog.getByRole('combobox', { name: '거래 유형', exact: true }).selectOption('boss')
  await dialog.getByLabel('금액', { exact: true }).fill('100억')
  await button(page, '거래 저장').click()
  await expect(dialog).toHaveCount(0)
  await nav(page, '대시보드')
}
test('첫 방문부터 저장, 초기화, 교체, 병합과 통계 복원', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await newBook(page)
  const balance = page.locator('.ml-stat').filter({ hasText: '보유 메소' }).locator('strong')
  await expect(balance).toHaveText('100억')
  await page.reload()
  await expect(balance).toHaveText('100억')
  await nav(page, '데이터 관리')
  const downloading = page.waitForEvent('download')
  await button(page, 'JSON 백업').click()
  const file = await (await downloading).path()
  const backup = JSON.parse(await readFile(file, 'utf8'))
  expect(backup.transactions[0].amount).toBe('10000000000')
  expect(backup.schemaVersion).toBe(2)
  const upload = page.getByLabel('JSON 복원')
  await upload.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await expect(page.getByRole('alert')).toContainText('손상')
  await expect(page.getByText(/계정 1개 · 캐릭터 1명 · 거래 1건/)).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await button(page, '내 장부 초기화').click()
  await expect(page.getByText(/계정 0개 · 캐릭터 0명/)).toBeVisible()
  await upload.setInputFiles(file)
  await expect(page.getByRole('dialog')).toContainText('불러올 장부')
  await button(page, '닫기').click()
  await expect(page.getByText(/계정 0개 · 캐릭터 0명/)).toBeVisible()
  await upload.setInputFiles(file)
  await button(page, '교체하여 복원').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await upload.setInputFiles(file)
  await page.getByLabel('복원 방식').selectOption('merge')
  await button(page, '병합하여 복원').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await nav(page, '대시보드')
  await expect(balance).toHaveText('100억')
  expect(errors).toEqual([])
})
test('모바일 메뉴와 테마 유지, 데모 분리 및 삭제', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('./')
  await button(page, '메뉴 열기').click()
  await page.getByRole('navigation').first().getByText('이용 가이드').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('이용 가이드')
  await page.getByText('내 장부 시작하기').click()
  await button(page, '라이트 테마').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await button(page, '다크 테마').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, '메뉴 열기').click()
  await nav(page, '데이터 관리')
  await page.getByText('데모 데이터 불러오기').click()
  await expect(page.locator('.ml-stat')).toHaveCount(12)
  for (const name of [
    '거래 장부',
    '캐릭터 관리',
    '장비 자산',
    '시간·PC방',
    '수익성 분석',
    '투자 시뮬레이터',
    '데이터 관리',
  ]) {
    await button(page, '메뉴 열기').click()
    await nav(page, name)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(
      true,
    )
  }
  page.once('dialog', (d) => d.accept())
  await button(page, '데모 데이터 삭제').click()
  await expect(page.getByText(/계정 0개 · 캐릭터 0명/)).toBeVisible()
})
test('이미 로드된 앱에서 오프라인 계산과 새 탭 동기화', async ({ page, context }) => {
  await newBook(page)
  const other = await context.newPage()
  await other.goto('app/')
  const balance = other.locator('.ml-stat').filter({ hasText: '보유 메소' }).locator('strong')
  await expect(balance).toHaveText('100억')
  await context.setOffline(true)
  await page.keyboard.press('n')
  await page.getByRole('dialog').getByLabel('금액', { exact: true }).fill('5억')
  await button(page, '거래 저장').click()
  await expect(balance).toHaveText('105억')
  await nav(page, '수익성 분석')
  await expect(page.getByRole('heading', { name: '캐릭터별 손익' })).toBeVisible()
  await context.setOffline(false)
})
test('모든 정적 페이지, SEO 및 배포 경로에서 외부 요청 없음', async ({ page, baseURL, request }) => {
  const invalid: string[] = []
  const base = baseURL!
  page.on('request', (req) => {
    if (!req.url().startsWith(base) && req.url().startsWith('http')) invalid.push(req.url())
  })
  page.on('response', (res) => {
    if (res.status() >= 400) invalid.push(res.url())
  })
  page.on('pageerror', (e) => invalid.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') invalid.push(e.text())
  })
  await page.goto('./')
  await expect(page.locator('.landscape')).toHaveJSProperty('complete', true)
  expect(
    await page.locator('.landscape').evaluate((img) => (img as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0)
  const sitemap = await (await request.get('sitemap.xml')).text()
  const paths = [...sitemap.matchAll(/<loc>(.+?)<\/loc>/g)].map((m) => new URL(m[1]).pathname)
  expect(paths).toHaveLength(12)
  for (const path of paths) {
    expect(path.startsWith(new URL(base).pathname)).toBe(true)
    const response = await request.get(path)
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html).toContain('rel="canonical"')
    expect(html).toContain('<h1')
    expect(html).not.toContain('noindex')
  }
  await page.getByText('데모 둘러보기').click()
  await expect(page.locator('.ml-stat')).toHaveCount(12)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
  expect(invalid).toEqual([])
})

test('미래 거래 거부, 스크립트 모양의 설명은 텍스트로 유지', async ({ page }) => {
  await page.goto('app/transactions/?demo=1')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('n')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('금액', { exact: true }).fill('500')
  const when = dialog.locator('input[name=when]')
  await when.fill('2099-01-01T09:30')
  await button(page, '거래 저장').click()
  await expect(dialog.getByRole('alert')).toContainText('미래')
  await when.fill('2024-01-01T09:30')
  const note = '<img src=x onerror=alert(42)>'
  await dialog.getByLabel('설명').fill(note)
  await button(page, '거래 저장').click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('searchbox').first().fill(note)
  await expect(page.getByText(note, { exact: true })).toBeVisible()
  await expect(page.locator('img[src=x]')).toHaveCount(0)
})
